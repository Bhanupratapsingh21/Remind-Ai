import prisma from "../../config/db";
import { ReminderService } from "../reminders/reminder.service";
import { SpekoService, isSpekoCallId, toSessionId } from "../speko/speko.service";
import { FRIEND_MAX_ATTEMPTS, InviteService } from "../invites/invite.service";
import { SchedulerService } from "../../queues/reminder.queue";
import { ENV } from "../../config/env";
import { redisClient } from "../../config/redis";
import { EmailService } from "../../services/email.service";

/** The phone carrier refused or broke the call; not the user's fault */
export function isCarrierFault(reason?: string | null): boolean {
  return (
    !!reason &&
    /providerfault|sip-\d{3}|sip-outbound|insufficient|trunk|carrier_rejected|sip_carrier|sip_dial_rejected/i.test(reason)
  );
}

/**
 * Tell the owner when the carrier refuses calls (e.g. a number expires or the balance runs out). At most one email per hour, so a burst of retries doesn't flood the inbox.
 */
async function alertCarrierFault(reason: string, userId: string, callId: string) {
  console.error(`🚨 [CallService] Carrier refused call ${callId} for user ${userId}: ${reason}`);
  if (!ENV.ADMIN_ALERT_EMAIL) return;
  try {
    const first = await redisClient.set("alert:carrier-fault", "1", "EX", 3600, "NX");
    if (!first) return;
    await EmailService.sendPlain(
      ENV.ADMIN_ALERT_EMAIL,
      "Remind: calls are being refused by the phone carrier",
      [
        "A reminder call failed before it reached the user's phone.",
        "",
        `Reason: ${reason}`,
        `Call: ${callId}`,
        `User: ${userId}`,
        "",
        "Usually this means the calling number or the Speko balance needs attention: check the Speko dashboard.",
        "You'll get at most one of these emails per hour.",
      ].join("\n")
    );
  } catch (error) {
    console.error("❌ [CallService] Could not send carrier alert:", error);
  }
}

/** Attempt outcomes that trigger the retry policy */
const RETRYABLE_STATUSES = ["NO_ANSWER", "BUSY", "FAILED", "VOICEMAIL"];
/** Attempt statuses that mean the call is over */
const FINAL_ATTEMPT_STATUSES = ["COMPLETED", ...RETRYABLE_STATUSES];
/** A CALLING reminder with no webhook for this long gets checked against the Speko API */
const STUCK_CALL_MINUTES = 15;

export class CallService {
  /**
   * Initiate an outbound call for a reminder attempt
   */
  public static async initiateOutboundCall(params: {
    reminderId: string;
    attemptNumber: number;
    cycleAttempt: number;
  }) {
    const { reminderId, attemptNumber, cycleAttempt } = params;

    const reminder = await prisma.reminder.findUnique({
      where: { id: reminderId },
      include: { user: true },
    });

    if (!reminder) {
      console.warn(`[CallService] Reminder ${reminderId} not found. Skipping call.`);
      return null;
    }

    // Stop if already completed or cancelled
    if (["COMPLETED", "CANCELLED"].includes(reminder.status)) {
      console.log(
        `[CallService] Reminder ${reminderId} is ${reminder.status}. Halting outbound call.`
      );
      return null;
    }

    // Friend reminder: only ever dial a friend who accepted the invite and hasn't blocked Remind.
    // Every path to the dialler (schedule, retry, snooze, "Call now") passes through here.
    const isFriend = !!reminder.recipientPhone;
    if (isFriend) {
      const blocked = await InviteService.isOptedOut(reminder.recipientPhone!);
      if (reminder.inviteStatus !== "ACCEPTED" || blocked) {
        console.warn(
          `🚫 [CallService] Friend reminder ${reminderId} not dialled (invite ${reminder.inviteStatus}${blocked ? ", number blocked" : ""}).`
        );
        await prisma.reminder.update({
          where: { id: reminderId },
          data: { status: blocked ? "CANCELLED" : reminder.status === "AWAITING_FRIEND" ? "AWAITING_FRIEND" : "FAILED" },
        });
        return null;
      }
      // "At most two tries" is a promise to the friend: in-call snoozes and retries all count
      const placed = await prisma.reminderAttempt.count({ where: { reminderId, callId: { not: null } } });
      if (placed >= FRIEND_MAX_ATTEMPTS) {
        console.warn(`🚫 [CallService] Friend reminder ${reminderId} already called ${placed} times; stopping.`);
        await prisma.reminder.update({ where: { id: reminderId }, data: { status: "MISSED" } });
        return null;
      }
    }

    // Calls need E.164 with no spaces; older accounts saved numbers like "+91 98765 43210"
    const recipientPhone = (isFriend ? reminder.recipientPhone : reminder.user.phone)?.replace(/[^\d+]/g, "") || null;
    if (!recipientPhone) {
      console.error(`[CallService] User ${reminder.userId} has no registered phone number.`);
      await prisma.reminder.update({
        where: { id: reminderId },
        data: { status: "FAILED" },
      });
      return null;
    }

    // Cost / abuse guard: phone numbers are not verified, so cap calls per user per rolling day
    const callsToday = await prisma.reminderAttempt.count({
      where: {
        reminder: { userId: reminder.userId },
        createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        callId: { not: null },
      },
    });
    if (callsToday >= ENV.MAX_CALLS_PER_USER_PER_DAY) {
      console.warn(
        `🚧 [CallService] User ${reminder.userId} hit the daily cap of ${ENV.MAX_CALLS_PER_USER_PER_DAY} calls. Reminder ${reminderId} marked FAILED.`
      );
      await prisma.reminder.update({ where: { id: reminderId }, data: { status: "FAILED" } });
      return null;
    }

    // Idempotency: check if this attempt was already initiated
    let attempt = await prisma.reminderAttempt.findUnique({
      where: {
        reminderId_attemptNumber: {
          reminderId,
          attemptNumber,
        },
      },
    });

    if (attempt && attempt.status !== "FAILED") {
      console.warn(
        `[CallService] Attempt #${attemptNumber} for reminder ${reminderId} already exists (status: ${attempt.status}). Skipping duplicate call.`
      );
      return attempt;
    }

    // Create or reset attempt record
    if (!attempt) {
      attempt = await prisma.reminderAttempt.create({
        data: {
          reminderId,
          attemptNumber,
          channel: reminder.notificationChannel,
          status: "INITIATED",
          startedAt: new Date(),
        },
      });
    }

    // Mark reminder as CALLING; retryCount tracks the position in the current retry cycle
    await prisma.reminder.update({
      where: { id: reminderId },
      data: {
        status: "CALLING",
        retryCount: cycleAttempt,
      },
    });

    try {
      console.log(
        `📞 [CallService] Initiating call for reminder "${reminder.title}" to ${recipientPhone} (Attempt #${attemptNumber}, try ${cycleAttempt}/${reminder.maxAttempts})`
      );

      const callResponse = await SpekoService.createOutboundCall({
        phoneNumber: recipientPhone,
        userId: reminder.userId,
        userName: (isFriend ? reminder.recipientName : reminder.user.name) || "there",
        senderName: isFriend ? reminder.user.name?.split(/\s+/)[0] || "your friend" : undefined,
        reminderId: reminder.id,
        title: reminder.title,
        description: reminder.description,
        priority: reminder.priority,
        attemptNumber,
        timezone: reminder.timezone || reminder.user.timezone || "Asia/Kolkata",
        voicePersona: reminder.voicePersona || reminder.user.preferredVoice,
        tone: reminder.callTone || reminder.user.callTone,
      });

      // Update attempt with the call ID
      const updatedAttempt = await prisma.reminderAttempt.update({
        where: { id: attempt.id },
        data: {
          callId: callResponse.id,
          status: "RINGING",
        },
      });

      return updatedAttempt;
    } catch (error: any) {
      console.error(`❌ [CallService] Call initiation failed for reminder ${reminderId}:`, error.message);

      await prisma.reminderAttempt.update({
        where: { id: attempt.id },
        data: {
          status: "FAILED",
          failureReason: error.message,
          endedAt: new Date(),
        },
      });

      // Schedule retry if attempts remaining
      if (cycleAttempt < reminder.maxAttempts) {
        await prisma.reminder.update({
          where: { id: reminderId },
          data: { status: "SCHEDULED" },
        });
        await SchedulerService.scheduleRetry(reminderId, reminder.retryIntervalMinutes, cycleAttempt + 1);
      } else {
        await prisma.reminder.update({
          where: { id: reminderId },
          data: { status: "FAILED" },
        });
        await ReminderService.rollRepeat(reminderId);
      }

      throw error;
    }
  }

  /**
   * Handle call status events (ringing / in-progress)
   */
  public static async handleStatusUpdate(callId: string, callStatus: string) {
    if (!callId) return;

    const attempt = await prisma.reminderAttempt.findFirst({ where: { callId } });
    if (!attempt || FINAL_ATTEMPT_STATUSES.includes(attempt.status)) return;

    if (callStatus === "in-progress" && attempt.status !== "ANSWERED") {
      await prisma.reminderAttempt.update({
        where: { id: attempt.id },
        data: { status: "ANSWERED", answeredAt: new Date() },
      });
    } else if (callStatus === "ringing" && attempt.status === "INITIATED") {
      await prisma.reminderAttempt.update({
        where: { id: attempt.id },
        data: { status: "RINGING" },
      });
    }
  }

  /**
   * Handle webhook end-of-call or status report
   */
  public static async handleCallCompletion(data: {
    callId: string;
    status: string; // "COMPLETED" | "NO_ANSWER" | "BUSY" | "FAILED" | "VOICEMAIL"
    duration?: number;
    transcript?: string;
    userResponse?: string;
    failureReason?: string;
    answeredAt?: Date;
    endedAt?: Date;
  }) {
    const attempt = await prisma.reminderAttempt.findFirst({
      where: { callId: data.callId },
      include: { reminder: true },
    });

    if (!attempt) {
      console.warn(`[CallService] No attempt record found for call ID: ${data.callId}`);
      return;
    }

    // Duplicate end-of-call report (e.g. webhook retry after reconciliation already ran)
    if (FINAL_ATTEMPT_STATUSES.includes(attempt.status) && attempt.endedAt) {
      return;
    }

    const { reminder } = attempt;

    // Update attempt
    await prisma.reminderAttempt.update({
      where: { id: attempt.id },
      data: {
        status: data.status,
        duration: data.duration,
        transcript: data.transcript,
        userResponse: data.userResponse,
        failureReason: data.failureReason,
        answeredAt: data.answeredAt ?? attempt.answeredAt,
        endedAt: data.endedAt || new Date(),
      },
    });

    if (isCarrierFault(data.failureReason)) {
      await alertCarrierFault(data.failureReason!, reminder.userId, data.callId);
    }

    await prisma.callLog.create({
      data: {
        reminderId: reminder.id,
        userId: reminder.userId,
        callSid: data.callId,
        duration: data.duration,
        status: data.status,
        transcript: data.transcript,
        userResponse: data.userResponse,
      },
    });

    console.log(
      `📊 [CallService] Call ended for reminder "${reminder.title}" - Attempt #${attempt.attemptNumber} -> ${data.status}`
    );

    // Only the call the reminder is currently waiting on drives the retry policy. If a tool completed,
    // cancelled or snoozed it during the call, or a newer call was scheduled, leave the status alone.
    const refreshedReminder = await prisma.reminder.findUnique({ where: { id: reminder.id } });
    if (!refreshedReminder || refreshedReminder.status !== "CALLING") {
      return;
    }

    // Unanswered / Busy / Voicemail / Failed calls -> Evaluate retry policy
    if (RETRYABLE_STATUSES.includes(data.status)) {
      const cycleAttempt = refreshedReminder.retryCount || 1;
      if (cycleAttempt < refreshedReminder.maxAttempts) {
        console.log(
          `🔄 [CallService] Call ${data.status}. Scheduling try ${cycleAttempt + 1}/${refreshedReminder.maxAttempts} in ${refreshedReminder.retryIntervalMinutes} mins.`
        );
        await prisma.reminder.update({
          where: { id: reminder.id },
          data: { status: "SCHEDULED" },
        });
        await SchedulerService.scheduleRetry(
          reminder.id,
          refreshedReminder.retryIntervalMinutes,
          cycleAttempt + 1
        );
      } else {
        console.log(
          `⚠️ [CallService] Max attempts (${refreshedReminder.maxAttempts}) reached for reminder "${reminder.title}". Marking as MISSED.`
        );
        await prisma.reminder.update({
          where: { id: reminder.id },
          data: { status: "MISSED" },
        });
        await ReminderService.rollRepeat(reminder.id);
      }
    } else if (data.status === "COMPLETED") {
      // Call finished normally without a complete / snooze / cancel tool call
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: { status: "ACKNOWLEDGED" },
      });
      await ReminderService.rollRepeat(reminder.id);
    }
  }

  /**
   * Reminders stuck in CALLING (webhook lost or never delivered): ask Speko how the call ended.
   */
  public static async reconcileStuckCalls() {
    await InviteService.expireStale().catch((error) => console.error("❌ [Invites] Expiry sweep failed:", error));

    const stuck = await prisma.reminder.findMany({
      where: {
        status: "CALLING",
        updatedAt: { lt: new Date(Date.now() - STUCK_CALL_MINUTES * 60 * 1000) },
      },
      include: { attempts: { orderBy: { attemptNumber: "desc" }, take: 1 } },
    });

    for (const reminder of stuck) {
      const attempt = reminder.attempts[0];
      if (!attempt?.callId || !isSpekoCallId(attempt.callId)) continue;
      await this.reconcileSpekoCall(attempt.callId);
    }
  }

  /** A Speko call whose report never arrived: read the call and close the attempt if it has ended */
  private static async reconcileSpekoCall(callId: string) {
    try {
      const call = await SpekoService.getCall(toSessionId(callId));
      if (!call.ended_at) return;

      const report = call.report;
      const status = SpekoService.mapOutcome(report?.outcome, report?.contact ? report.contact === "connected" : undefined);
      console.log(`🧹 [CallService] Reconciling Speko call ${callId} (${report?.outcome ?? call.status}) -> ${status}`);

      await this.handleCallCompletion({
        callId: callId,
        status,
        duration: call.duration_seconds ?? 0,
        transcript: SpekoService.formatTranscript(report?.transcript ?? call.transcript),
        userResponse: report?.summary,
        failureReason: status !== "COMPLETED" ? `speko:${report?.outcome ?? call.status}` : undefined,
        endedAt: new Date(call.ended_at),
      });
    } catch (error: any) {
      console.error(`❌ [CallService] Could not reconcile Speko call ${callId}:`, error.response?.data || error.message);
    }
  }

  /**
   * Manual retry triggered by user from UI
   */
  public static async manualRetry(reminderId: string, userId: string) {
    const reminder = await prisma.reminder.findFirst({
      where: { id: reminderId, userId },
    });

    if (!reminder || reminder.deletedAt) {
      throw new Error("Reminder not found or unauthorized");
    }
    if (reminder.status === "CALLING") {
      throw new Error("A call for this reminder is already in progress.");
    }
    if (reminder.recipientPhone) {
      throw new Error("Reminders for a friend only call at the time they accepted.");
    }

    // Reset status to SCHEDULED and trigger immediately as a fresh retry cycle
    await prisma.reminder.update({
      where: { id: reminderId },
      data: {
        status: "SCHEDULED",
        scheduledAt: new Date(),
        retryCount: 0,
      },
    });

    return await SchedulerService.startNewCycle(reminderId, new Date());
  }
}
