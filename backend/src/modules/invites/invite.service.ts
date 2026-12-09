import crypto from "crypto";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import prisma from "../../config/db";
import { ENV } from "../../config/env";
import { toE164 } from "../../utils/phone.utils";
import { SchedulerService } from "../../queues/reminder.queue";
import { ReminderInputError, refundFreeTestIfUnused } from "../reminders/reminder.service";
import { resolveTone } from "../agent/voices";

/**
 * "Remind a friend": a user asks Remind to call someone else. That person never signed up, so nothing
 * rings until they open the invite link and accept, and anyone can block their number for good.
 */

/** A friend gets the call and at most one retry */
export const FRIEND_MAX_ATTEMPTS = 2;
/** Friend reminders per recipient number per rolling day, across all senders */
const RECIPIENT_DAILY_CAP = 3;
/** Accepting this close to the call time (or later) moves the call to this far from now */
const MIN_ACCEPT_LEAD_MS = 60_000;

const TONE_LABELS: Record<string, string> = {
  desimom: "Desi Mom",
  desidad: "Desi Dad",
  bhai: "Bhai",
  girlfriend: "Girlfriend",
  boyfriend: "Boyfriend",
  chillfriend: "Chill Friend",
  rudeboss: "Rude Manager",
  assistant: "Assistant",
  friendly: "Friendly",
  professional: "Professional",
  disciplined: "Disciplined",
  gentle: "Gentle",
  hinglish: "Hinglish",
};

/** "+919876543210" -> "+91 ••••• •3210" */
const maskPhone = (e164: string) => {
  const parsed = parsePhoneNumberFromString(e164);
  const digits = parsed ? String(parsed.nationalNumber) : e164.replace(/\D/g, "");
  const code = parsed ? `+${parsed.countryCallingCode} ` : "";
  return `${code}${"•".repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
};

const firstName = (name?: string | null) => (name || "Your friend").trim().split(/\s+/)[0];

export class InviteService {
  public static newToken(): string {
    return crypto.randomBytes(18).toString("base64url");
  }

  public static inviteUrl(token: string): string {
    return `${ENV.CLIENT_URL.replace(/\/$/, "")}/invite/${token}`;
  }

  public static async isOptedOut(phone: string): Promise<boolean> {
    return (await prisma.phoneOptOut.count({ where: { phone } })) > 0;
  }

  /**
   * Check a friend's number before creating the reminder; returns it in E.164.
   * Same country as the sender (calling hours use the sender's timezone), not the sender's own number,
   * not blocked, and not already flooded with friend reminders today.
   */
  public static async validateRecipient(sender: { id: string; phone: string | null }, raw: string): Promise<string> {
    const phone = toE164(raw);
    if (!phone) throw new ReminderInputError("That phone number doesn't look right. Include the country code, e.g. +91.");

    if (sender.phone) {
      const own = toE164(sender.phone);
      if (own === phone) throw new ReminderInputError("That's your own number. Create a normal reminder instead.");
      const senderCountry = own && parsePhoneNumberFromString(own)?.countryCallingCode;
      const friendCountry = parsePhoneNumberFromString(phone)?.countryCallingCode;
      if (senderCountry && friendCountry && senderCountry !== friendCountry) {
        throw new ReminderInputError(`For now you can only remind friends with a +${senderCountry} number.`);
      }
    }

    if (await this.isOptedOut(phone)) {
      throw new ReminderInputError("This number has asked not to get Remind calls from friends.");
    }

    const recent = await prisma.reminder.count({
      where: { recipientPhone: phone, createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } },
    });
    if (recent >= RECIPIENT_DAILY_CAP) {
      throw new ReminderInputError("This number already has enough reminders from friends today. Try tomorrow.");
    }
    return phone;
  }

  private static async findByToken(token: string) {
    if (!token || token.length < 16) return null;
    return prisma.reminder.findFirst({
      where: { inviteToken: token, recipientPhone: { not: null }, deletedAt: { isSet: false } },
      include: { user: { select: { name: true } } },
    });
  }

  /** Close an invite nobody answered before its call time; the sender gets a free test back */
  private static async expire(reminder: { id: string; userId: string; status: string }) {
    await refundFreeTestIfUnused(reminder.id, reminder.userId, reminder.status);
    await prisma.reminder.update({
      where: { id: reminder.id },
      data: { status: "CANCELLED", inviteStatus: "EXPIRED", inviteRespondedAt: new Date() },
    });
  }

  /** Periodic sweep (runs with call reconciliation): invites still pending after their call time */
  public static async expireStale(): Promise<void> {
    const stale = await prisma.reminder.findMany({
      where: { status: "AWAITING_FRIEND", scheduledAt: { lt: new Date() } },
      select: { id: true, userId: true, status: true },
    });
    for (const reminder of stale) await this.expire(reminder);
    if (stale.length) console.log(`⌛ [Invites] Expired ${stale.length} unanswered friend invite(s)`);
  }

  /** What the invite page shows. Never the full phone number. */
  public static async getInvite(token: string) {
    let reminder = await this.findByToken(token);
    if (!reminder) return null;

    if (reminder.status === "AWAITING_FRIEND" && reminder.scheduledAt.getTime() < Date.now()) {
      await this.expire(reminder);
      reminder = (await this.findByToken(token))!;
    }

    return {
      senderName: firstName(reminder.user.name),
      friendName: reminder.recipientName,
      title: reminder.title,
      scheduledAt: reminder.scheduledAt,
      timezone: reminder.timezone,
      tone: resolveTone(reminder.callTone),
      toneLabel: TONE_LABELS[resolveTone(reminder.callTone)],
      maskedPhone: maskPhone(reminder.recipientPhone!),
      inviteStatus: reminder.inviteStatus,
      reminderStatus: reminder.status,
    };
  }

  /** The friend says yes: schedule the call (POST only, so link previews can never accept) */
  public static async accept(token: string) {
    const reminder = await this.findByToken(token);
    if (!reminder) throw new Error("Invite not found");
    if (reminder.inviteStatus === "ACCEPTED") return this.getInvite(token);
    if (reminder.status !== "AWAITING_FRIEND") {
      throw new ReminderInputError("This invite is no longer open.");
    }
    if (reminder.scheduledAt.getTime() < Date.now()) {
      await this.expire(reminder);
      throw new ReminderInputError("The time for this call has already passed. Ask your friend to send a new one.");
    }
    if (await this.isOptedOut(reminder.recipientPhone!)) {
      throw new ReminderInputError("This number is blocked from Remind calls.");
    }

    const callAt = new Date(Math.max(reminder.scheduledAt.getTime(), Date.now() + MIN_ACCEPT_LEAD_MS));
    await prisma.reminder.update({
      where: { id: reminder.id },
      data: {
        status: "SCHEDULED",
        scheduledAt: callAt,
        retryCount: 0,
        inviteStatus: "ACCEPTED",
        inviteRespondedAt: new Date(),
      },
    });
    await SchedulerService.startNewCycle(reminder.id, callAt);
    console.log(`🤝 [Invites] ${reminder.recipientName} accepted "${reminder.title}" for ${callAt.toISOString()}`);
    return this.getInvite(token);
  }

  /** The friend says no; with `block`, no friend can ever schedule a Remind call to this number */
  public static async decline(token: string, block: boolean) {
    const reminder = await this.findByToken(token);
    if (!reminder) throw new Error("Invite not found");

    if (!["CANCELLED", "COMPLETED"].includes(reminder.status)) {
      await SchedulerService.cancelPendingJobs(reminder.id);
      await refundFreeTestIfUnused(reminder.id, reminder.userId, reminder.status);
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: { status: "CANCELLED", inviteStatus: "DECLINED", inviteRespondedAt: new Date() },
      });
    }
    if (block) {
      await prisma.phoneOptOut.upsert({
        where: { phone: reminder.recipientPhone! },
        create: { phone: reminder.recipientPhone! },
        update: {},
      });
    }
    return this.getInvite(token);
  }
}
