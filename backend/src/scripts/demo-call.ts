/**
 * Demo: create (or update) a demo user and a real reminder that calls in a few seconds, through the
 * running backend. The call goes through the full pipeline, so tools really change the reminder.
 *
 *   npm run demo:call -- +919876543210 Harsh "darwaza band karna" desimom Kore 45
 *   (phone, name, task, character, voice, seconds from now)
 */
import crypto from "crypto";
import bcrypt from "bcryptjs";
import prisma from "../config/db";
import { ReminderService } from "../modules/reminders/reminder.service";
import { SchedulerService } from "../queues/reminder.queue";

/** The demo user may be called at any hour (the app's default window is 08:00-22:00) */
const DEMO_HOURS = { callingStartTime: "00:00", callingEndTime: "23:59" };

async function main() {
  const [phone, name, title, tone, voice, inSec] = process.argv.slice(2);
  const user = await prisma.user.upsert({
    where: { email: "demo@remind-ai.test" },
    update: { name, phone, callTone: tone, preferredVoice: voice, plan: "PRO", maxReminders: 100, ...DEMO_HOURS },
    create: {
      email: "demo@remind-ai.test", name, phone, callTone: tone, preferredVoice: voice, plan: "PRO", maxReminders: 100,
      password: await bcrypt.hash(crypto.randomBytes(16).toString("hex"), 10),
      isEmailVerified: true, isOnboarded: true, ...DEMO_HOURS,
    },
  });
  // One demo reminder at a time: cancel earlier ones and their queued calls
  const open = await prisma.reminder.findMany({ where: { userId: user.id, status: { notIn: ["COMPLETED", "CANCELLED"] } } });
  for (const r of open) {
    await SchedulerService.cancelPendingJobs(r.id);
    await prisma.reminder.update({ where: { id: r.id }, data: { status: "CANCELLED" } });
  }

  const reminder = await ReminderService.createReminder({
    userId: user.id, title, scheduledAt: new Date(Date.now() + Number(inSec || 45) * 1000),
    timezone: "Asia/Kolkata", priority: "HIGH", callTone: tone, voicePersona: voice,
    retryPolicy: { maxAttempts: 1, retryIntervalMinutes: 10 },
  });
  console.log(`user ${user.id}  reminder ${reminder.id}  status ${reminder.status}  at ${reminder.scheduledAt.toISOString()}`);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
