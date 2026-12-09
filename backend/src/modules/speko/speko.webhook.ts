import { NextFunction, Request, Response } from "express";
import { Webhook } from "standardwebhooks";
import prisma from "../../config/db";
import { ENV } from "../../config/env";
import { CallService } from "../calls/call.service";
import { ToolCallResult, AgentToolsService } from "../agent/agent.tools";
import { SpekoService, toSpekoCallId } from "./speko.service";

/**
 * Speko signs tool and call webhooks with Standard Webhooks (webhook-id / -timestamp / -signature).
 * Depending on how Speko treats the secret we gave it, the HMAC key is either the base64-decoded
 * secret (the library default) or its raw bytes, so accept a valid signature under either.
 */
const verifySignature = (raw: string, headers: Record<string, string>): boolean => {
  const secret = ENV.SPEKO_WEBHOOK_SECRET;
  const candidates: Array<() => Webhook> = [
    () => new Webhook(secret),
    () => new Webhook(secret, { format: "raw" }),
  ];
  for (const make of candidates) {
    try {
      make().verify(raw, headers);
      return true;
    } catch {
      // try the next key form
    }
  }
  return false;
};

/** Express middleware for the raw-body Speko routes: checks the signature, then parses JSON into req.body */
export const verifySpekoWebhook = (req: Request, res: Response, next: NextFunction): void => {
  const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";

  if (!ENV.SPEKO_WEBHOOK_SECRET) {
    if (ENV.NODE_ENV === "production") {
      console.error("❌ [Speko Webhook] SPEKO_WEBHOOK_SECRET is not set; rejecting webhook.");
      res.status(503).json({ error: "Webhook secret not configured" });
      return;
    }
  } else {
    const headers = {
      "webhook-id": req.header("webhook-id") || "",
      "webhook-timestamp": req.header("webhook-timestamp") || "",
      "webhook-signature": req.header("webhook-signature") || "",
    };
    if (!verifySignature(raw, headers)) {
      res.status(401).json({ error: "Invalid webhook signature" });
      return;
    }
  }

  try {
    req.body = raw ? JSON.parse(raw) : {};
  } catch {
    res.status(400).json({ error: "Body is not JSON" });
    return;
  }
  next();
};

/** The reminder a Speko session belongs to, from the attempt we stored when dialing (never from the LLM) */
const resolveSession = async (sessionId?: string): Promise<{ reminderId?: string; userId?: string }> => {
  if (!sessionId) return {};
  const attempt = await prisma.reminderAttempt.findFirst({
    where: { callId: toSpekoCallId(sessionId) },
    include: { reminder: { select: { id: true, userId: true } } },
  });
  return attempt ? { reminderId: attempt.reminder.id, userId: attempt.reminder.userId } : {};
};

/** Pick the first present value among possible field spellings (snake_case on the wire, camelCase in places) */
const pick = (obj: any, ...keys: string[]) => {
  for (const key of keys) if (obj?.[key] !== undefined && obj?.[key] !== null) return obj[key];
  return undefined;
};

export class SpekoWebhookController {
  /**
   * Tool calls during a Speko call.
   * POST /api/webhooks/speko/tools  body: { tool, args, session_id, tool_call_id, idempotency_key }
   * The JSON we answer is handed to the model as the tool result (Speko waits at most 4 s).
   */
  public static async handleTool(req: Request, res: Response): Promise<void> {
    const { tool, args = {}, session_id: sessionId, tool_call_id: toolCallId = `tool_${Date.now()}` } = req.body || {};
    console.log(`🔧 [Speko Webhook] Tool ${tool} for session ${sessionId}`, args);

    try {
      const { reminderId, userId } = await resolveSession(sessionId);
      let result: ToolCallResult;

      if (tool !== "create_reminder" && !reminderId) {
        result = { toolCallId, error: "Could not identify the reminder for this call." };
      } else {
        switch (tool) {
          case "complete_reminder":
            result = await AgentToolsService.completeReminder(reminderId!, toolCallId);
            break;
          case "snooze_reminder":
            result = await AgentToolsService.snoozeReminder(reminderId!, args, toolCallId);
            break;
          case "cancel_reminder":
            result = await AgentToolsService.cancelReminder(reminderId!, toolCallId);
            break;
          case "get_reminder":
            result = await AgentToolsService.getReminder(reminderId!, toolCallId);
            break;
          case "create_reminder":
            result = userId
              ? await AgentToolsService.createReminder(userId, args, toolCallId, reminderId)
              : { toolCallId, error: "Could not identify the user for this call." };
            break;
          default:
            result = { toolCallId, error: `Tool "${tool}" not recognized.` };
        }
      }

      // Errors go back as a normal 200 result so the model can tell the user, rather than a failed tool
      res.status(200).json(result.error ? { ok: false, error: result.error } : { ok: true, result: result.result });
    } catch (error: any) {
      console.error("❌ [Speko Webhook] Tool failed:", error);
      res.status(200).json({ ok: false, error: "Something went wrong on our side." });
    }
  }

  /**
   * Call lifecycle events.
   * POST /api/webhooks/speko/events  (call.status, call.report)
   * call.report is the durable end-of-call record (Speko retries it); call.status only moves
   * ringing/answered along and records dial failures right away.
   */
  public static async handleEvent(req: Request, res: Response): Promise<void> {
    const body = req.body || {};
    const type: string = pick(body, "type", "event") || "";
    const data = body.data && typeof body.data === "object" ? { ...body, ...body.data } : body;
    const sessionId: string | undefined = pick(data, "session_id", "sessionId");

    console.log(`📥 [Speko Webhook] ${type || "event"} for session ${sessionId}`);
    // Payload shapes are documented loosely; keep the raw event until real calls confirm the fields
    console.log(`   ${JSON.stringify(body).slice(0, 2000)}`);

    if (!sessionId) {
      res.status(200).json({ ok: true, ignored: "no session_id" });
      return;
    }
    const callId = toSpekoCallId(sessionId);

    try {
      if (type === "call.status") {
        const status = String(pick(data, "status") || "").toLowerCase();
        const eventType = String(pick(data, "event_type", "eventType") || "").toLowerCase();

        if (eventType.includes("answered") || status === "answered" || status === "in_progress") {
          await CallService.handleStatusUpdate(callId, "in-progress");
        } else if (eventType.includes("ringing") || status === "ringing") {
          await CallService.handleStatusUpdate(callId, "ringing");
        } else if (status === "failed") {
          // The call never connected; the report may follow, and a duplicate is ignored
          const cause = pick(data, "end_reason", "failure_cause", "sip_status") || "failed";
          await CallService.handleCallCompletion({
            callId: callId,
            status: "FAILED",
            duration: 0,
            failureReason: `speko:${cause}`,
          });
        }
      } else if (type === "call.report") {
        const report = data.report && typeof data.report === "object" ? { ...data, ...data.report } : data;
        const outcome: string | undefined = pick(report, "outcome");
        const answered: boolean | undefined = pick(report, "answered");
        const status = SpekoService.mapOutcome(outcome, answered);
        const endedAt = pick(report, "ended_at", "endedAt");
        const answeredAt = pick(report, "answered_at", "answeredAt");

        // Duration drives free-test accounting (CONNECTED_CALL), so it must be right:
        // zero when nobody talked, and read from the call itself if the report lacks it
        let duration = Math.round(Number(pick(report, "duration_seconds", "durationSeconds")) || 0);
        if (["NO_ANSWER", "BUSY", "FAILED"].includes(status)) {
          duration = 0;
        } else if (status === "COMPLETED" && !duration) {
          try {
            duration = Math.round((await SpekoService.getCall(sessionId)).duration_seconds || 0) || 1;
          } catch {
            duration = 1; // it connected; count it even if the length is unknown
          }
        }

        await CallService.handleCallCompletion({
          callId: callId,
          status,
          duration,
          transcript: SpekoService.formatTranscript(pick(report, "transcript")),
          userResponse: pick(report, "summary"),
          failureReason:
            status !== "COMPLETED" ? `speko:${outcome || "unknown"}/${pick(report, "end_reason") || ""}` : undefined,
          answeredAt: answeredAt ? new Date(answeredAt) : undefined,
          endedAt: endedAt ? new Date(endedAt) : new Date(),
        });
      }

      res.status(200).json({ ok: true });
    } catch (error: any) {
      console.error("❌ [Speko Webhook] Event failed:", error);
      // 5xx makes Speko retry the durable events
      res.status(500).json({ ok: false, error: error.message });
    }
  }
}
