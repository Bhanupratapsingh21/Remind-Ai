import { Request, Response } from "express";
import prisma from "../../config/db";
import { CallService } from "../calls/call.service";
import { AgentToolsService } from "../agent/agent.tools";

/**
 * Development only: play out a call's result without placing a real call (mock mode, demos).
 * POST /api/webhooks/simulate  { reminderId, outcome: "DONE" | "SNOOZE" | "CANCEL" | "NO_ANSWER", minutes? }
 */
export class SimulateController {
  public static async simulateCallResult(req: Request, res: Response): Promise<void> {
    const { reminderId, outcome, minutes } = req.body;

    try {
      if (outcome === "DONE") {
        const result = await AgentToolsService.completeReminder(reminderId, "sim_tool_done");
        res.status(200).json({ success: true, result });
        return;
      }

      if (outcome === "SNOOZE") {
        const result = await AgentToolsService.snoozeReminder(reminderId, { minutes: minutes || 30 }, "sim_tool_snooze");
        res.status(200).json({ success: true, result });
        return;
      }

      if (outcome === "CANCEL") {
        const result = await AgentToolsService.cancelReminder(reminderId, "sim_tool_cancel");
        res.status(200).json({ success: true, result });
        return;
      }

      if (outcome === "NO_ANSWER") {
        const attempt = await prisma.reminderAttempt.findFirst({
          where: { reminderId },
          orderBy: { attemptNumber: "desc" },
        });
        if (attempt?.callId) {
          await CallService.handleCallCompletion({
            callId: attempt.callId,
            status: "NO_ANSWER",
            failureReason: "simulated:no_answer",
          });
        }
        res.status(200).json({ success: true, message: "Simulated NO_ANSWER" });
        return;
      }

      res.status(400).json({ success: false, message: "Invalid outcome specified" });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  }
}
