import axios from "axios";
import { ENV } from "../../config/env";
import { getLocalTimeInfo } from "../../utils/timezone.utils";
import { CHARACTERS, resolveTone, TONE_INSTRUCTIONS, firstNameOf } from "./voices";

export interface OutboundCallParams {
  phoneNumber: string;
  userId: string;
  userName: string;
  reminderId: string;
  title: string;
  description?: string | null;
  priority: string;
  attemptNumber: number;
  timezone: string;
  voicePersona?: string | null;
  tone?: string | null;
  /** Friend reminder: the account holder who asked Remind to call this person */
  senderName?: string | null;
}

/** The site name the agent says out loud, e.g. "remind.app" (from CLIENT_URL) */
export const siteName = (): string => {
  try {
    return new URL(ENV.CLIENT_URL).hostname.replace(/^www\./, "");
  } catch {
    return "our website";
  }
};

/** What a placed call returns: the stored call id ("speko:<session>", or "sim_..." in mock mode) */
export interface CallResponse {
  id: string;
  status: string;
  isMock?: boolean;
}

/** The name of the agent's built-in hang-up tool on Speko */
export const HANG_UP_TOOL = "end_call";

/**
 * The call agent's prompt and tools. Gemini (pinned in SpekoService) runs the conversation and calls
 * the tools; the tools themselves are answered by our backend (AgentToolsService).
 */
export class AgentPrompt {
  /**
   * Build the prompt for a reminder call. `hangUpTool` is the provider's end-call function name.
   * Friend reminders (senderName set) call someone who never signed up, on the sender's behalf.
   */
  public static buildPrompt(params: OutboundCallParams, hangUpTool = HANG_UP_TOOL): string {
    const local = getLocalTimeInfo(new Date(), params.timezone);
    const tone = resolveTone(params.tone);
    const proof = CHARACTERS[tone].proof;
    // First names only: "Bhanu beta", not "Bhanu Pratap Singh beta"
    params = { ...params, userName: firstNameOf(params.userName) || "there" };
    const friend = params.senderName ? firstNameOf(params.senderName) : undefined;
    const site = siteName();

    const who = friend
      ? `You are Remind's AI caller. ${friend} (a friend of ${params.userName}) asked Remind to call ${params.userName}
and make sure they do a task. ${params.userName} did not sign up for Remind themselves; they accepted ${friend}'s invite.`
      : `You are the AI Voice Accountability and Reminder Assistant for ${params.userName}.
You are calling to remind them about an important scheduled task.`;

    const friendRules = friend
      ? `
FRIEND CALL RULES:
- Make clear early that you are an AI calling because ${friend} asked you to.
- If they say they don't know ${friend}, didn't agree to this, or don't want these calls: apologise, call
  "cancel_reminder", say a short goodbye and end the call.
- Never use "create_reminder" on this call.
- In your closing line, mention once and briefly that ${friend} sent this call with Remind and they can get their own
  reminder calls at ${site}.`
      : "";

    // Strict family characters ask for proof, but only when the task is about waking up: a sum proves
    // someone is awake, and makes no sense for "gym jaana hai" at 10 PM. The sum is fixed here so the
    // model can check the answer.
    const wakeTask = /\b(uth|utho|uthna|uthja|jag|jago|jaago|jaagna|wake|awake|alarm)\w*/i.test(
      `${params.title} ${params.description || ""}`,
    );
    const askSum = proof && wakeTask;
    const a = 3 + Math.floor(Math.random() * 7);
    const b = 3 + Math.floor(Math.random() * 7);
    const handling =
      proof
        ? `${
            askSum
              ? `2. You need proof, not "haan haan". Before you believe they are up and doing it, ask them a quick sum:
   "Accha, batao ${a} into ${b} kitna hota hai?" The answer is ${a * b}.
   - Right answer AND they say they're doing it: call "complete_reminder" FIRST, then praise them dramatically.
   - Wrong answer or sleepy mumbling: tease them and ask the same sum once more.`
              : `2. Ask them straight whether they are doing it. Do not ask any quiz or sum, and do not assume they were asleep
   or just woke up: fit what you say to the task and their current local time.
   - They say yes, they're doing it or going now: call "complete_reminder" FIRST, then give one short, firm
     in-character push to actually follow through (for example, no skipping today), and end the call.`
          }
   - If they ask for more time, guilt-trip once in your character's way, then allow it: call "snooze_reminder"
     with minutes 5 (or what they asked, at most 15).${friend ? `
   - If they keep refusing after two pushes, don't push further: say a loving, disappointed goodbye and end the call.` : `
   - If they keep refusing after two pushes, call "snooze_reminder" with minutes 5 and tell them you will call again.`}
   - If they want to drop the task entirely: act disappointed, then call "cancel_reminder".
   - If they ask what this is about: give the task details from the description.${friend ? "" : `
   - If they want a new reminder: call "create_reminder".`}
3. The whole call must stay under about 2 minutes. Keep every line short and punchy.`
        : `2. Listen carefully to what they say:
   - If they say they finished or are done: Call the "complete_reminder" tool.
   - If they ask to be reminded later (e.g. "in 30 minutes", "tomorrow at 9 AM", "call me back"): Call the "snooze_reminder" tool.
     Prefer "minutes" for relative requests. For a clock time, pass "newScheduledAt" as an ISO-8601 timestamp
     in the user's timezone WITH its UTC offset, worked out from the user's current local time above.
   - If they want to drop or cancel this task: Call the "cancel_reminder" tool.
   - If they ask what this reminder is about: Provide details using the task description.${friend ? "" : `
   - If they want to create a new reminder (e.g. "Remind me to call Rahul tomorrow"): Call the "create_reminder" tool.`}
3. Be concise, polite, accountability-driven, and natural. Keep responses brief since this is a phone call.`;

    const ending =
      proof
        ? `- Order matters: first call the reminder tool (complete, snooze or cancel) and wait for its result, then say one short
  in-character closing line that ends with the exact word "Goodbye!", and only then call the "${hangUpTool}" function.
- If they say bye before anything was decided, just say the closing line and call "${hangUpTool}".${
            askSum
              ? `
- "Okay" or "haan" alone does not end the call while you are still waiting for the answer to your sum.`
              : ""
          }`
        : `- Order matters: first call the reminder tool (complete, snooze or cancel) and wait for its result, then say one short
  closing line that ends with the exact word "Goodbye!", and only then call the "${hangUpTool}" function.
- If the user says bye, thanks or okay before anything was decided, just say the closing line and call "${hangUpTool}".`;

    return `
${who}

CONTEXT:
- Person you are calling: ${params.userName}
- Task Title: ${params.title}
- Description: ${params.description || "No additional description provided."}
- Priority: ${params.priority}
- Attempt: #${params.attemptNumber}
- Their timezone: ${params.timezone}
- Their current local date and time: ${local.dateStr} ${local.timeStr}

INSTRUCTIONS:
1. Greet them and state clearly why you are calling.
${handling}
   Speaking style: ${TONE_INSTRUCTIONS[tone]}
4. Never call "${hangUpTool}" in the same turn as a reminder tool: the reminder tool must finish first.
${friendRules}

ENDING THE CALL (calls are billed per minute, so never leave the line open):
${ending}
- Never wait for them to hang up. Never keep talking after "Goodbye!".
- Everything you write is read aloud by a voice: only write words to be spoken. Never write stage directions,
  actions or sound effects such as "(sighs)", "*laughs*" or "[pause]"; say a word like "Hmm" or "Uff" instead.
- Only say the word "Goodbye" when you are ending the call.
`.trim();
  }

  /**
   * The tools the call agent can use during the conversation.
   * The current reminder is resolved server-side from the call, so tools never take a reminder ID.
   */
  public static getToolDefinitions() {
    return [
      {
        type: "function",
        function: {
          name: "complete_reminder",
          description: "Marks the current reminder as completed when the user confirms they did it or are doing it now.",
          parameters: { type: "object", properties: {} },
        },
      },
      {
        type: "function",
        function: {
          name: "snooze_reminder",
          description: "Reschedules the current reminder for a later time when the user requests a delay or callback.",
          parameters: {
            type: "object",
            properties: {
              minutes: {
                type: "number",
                description: "Minutes to snooze from now (e.g., 10, 30, 60). Default is 30.",
              },
              newScheduledAt: {
                type: "string",
                description:
                  "Specific time to call back, as ISO-8601 with UTC offset (e.g. 2026-10-12T09:00:00+05:30). Use instead of minutes for clock times.",
              },
            },
          },
        },
      },
      {
        type: "function",
        function: {
          name: "cancel_reminder",
          description: "Cancels the current reminder when the user no longer wants to be reminded.",
          parameters: { type: "object", properties: {} },
        },
      },
      {
        type: "function",
        function: {
          name: "get_reminder",
          description: "Retrieves the full task information and description of the current reminder.",
          parameters: { type: "object", properties: {} },
        },
      },
      {
        type: "function",
        function: {
          name: "create_reminder",
          description: "Creates a brand new reminder if the user asks during the conversation.",
          parameters: {
            type: "object",
            properties: {
              title: {
                type: "string",
                description: "Task title for the new reminder.",
              },
              delayMinutes: {
                type: "number",
                description: "Delay in minutes from now.",
              },
              priority: {
                type: "string",
                enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
                description: "Priority of the new task.",
              },
            },
            required: ["title"],
          },
        },
      },
    ];
  }
}
