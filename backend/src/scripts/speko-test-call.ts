/**
 * Place one Speko test call to a phone, without the database or the scheduler.
 * Use it to check that India numbers connect and how a voice and language sound.
 *
 *   npm run speko:call -- +919876543210            (English, Indian accent)
 *   npm run speko:call -- +919876543210 hinglish   (Hinglish)
 *   npm run speko:call -- +919876543210 desimom    (any character with the real reminder prompt)
 *   npm run speko:call -- +919876543210 desidad Kartik   (character + voice)
 *   npm run speko:call -- +919876543210 desimom Kore "Harsh" "darwaza band karna"   (+ name and task)
 *
 * Needs SPEKO_API_KEY. Uses SPEKO_AGENT_ID when set, otherwise lets Speko pick the stack.
 */
import axios from "axios";
import type { OrganizationBalance, VoiceDialParams, VoiceDialResult } from "@spekoai/sdk";
import { ENV } from "../config/env";
import { describeSpekoError } from "../modules/speko/speko.service";
import { SpekoService } from "../modules/speko/speko.service";
import { AgentPrompt, HANG_UP_TOOL } from "../modules/agent/agent.prompt";
import { TONE_INSTRUCTIONS, firstMessageFor, resolveTone } from "../modules/agent/voices";

const http = axios.create({
  baseURL: ENV.SPEKO_BASE_URL,
  headers: { Authorization: `Bearer ${ENV.SPEKO_API_KEY}`, "Content-Type": "application/json" },
  timeout: 20000,
});

async function main() {
  const [to, toneArg, voiceArg, nameArg, taskArg] = process.argv.slice(2);
  const name = nameArg || "Bhanu";
  const task = taskArg || "subah 7 baje uthna aur gym jaana";
  if (!ENV.SPEKO_API_KEY) throw new Error("Set SPEKO_API_KEY in backend/.env first.");
  if (!to || !/^\+[1-9]\d{6,14}$/.test(to)) throw new Error("Pass the phone number in E.164, e.g. +919876543210");

  const tone = resolveTone(toneArg);
  const balance = (await http.get<OrganizationBalance>("/v1/credits/balance")).data;
  console.log(`Speko balance: $${balance.balanceUsd}`);

  const body: VoiceDialParams = {
    to,
    ...(ENV.SPEKO_AGENT_ID ? { agentId: ENV.SPEKO_AGENT_ID } : {}),
    intent: { language: SpekoService.languageFor(tone), optimizeFor: "latency" },
    systemPrompt: tone !== "friendly"
      ? AgentPrompt.buildPrompt(
          {
            phoneNumber: to,
            userId: "test",
            userName: name,
            reminderId: "test",
            title: task,
            priority: "HIGH",
            attemptNumber: 1,
            timezone: ENV.APP_TIMEZONE,
            tone,
          },
          HANG_UP_TOOL
        ) + "\n\nThis is a test call: tools may fail; if one does, just carry on and end the call warmly."
      : [
      "You are Remind, an AI that phones people to remind them about tasks. This is a short test call.",
      "Tell the person this is a test of Remind's new voice, ask how it sounds, chat for a moment,",
      'then say a short line ending with "Goodbye!" and call the end_call tool.',
      `Speaking style: ${TONE_INSTRUCTIONS[tone]}`,
    ].join(" "),
    firstMessage:
      tone !== "friendly"
        ? firstMessageFor(tone, name, task)
        : firstMessageFor(tone, "there", "testing Remind's new voice"),
    timezone: ENV.APP_TIMEZONE,
    maxDurationSeconds: 120,
    metadata: { purpose: "remind-test-call" },
    ...(ENV.SPEKO_FROM_NUMBER ? { from: ENV.SPEKO_FROM_NUMBER } : {}),
    ...SpekoService.pipelineParams(voiceArg, tone),
  };

  const { data } = await http.post<VoiceDialResult>("/v1/sessions/phone", body);
  console.log(`Dialing ${data.to} from ${data.from}: session ${data.sessionId} (${data.status})`);
}

// Exit as soon as the dial is placed: the Redis client (unused here) would otherwise keep the process alive
main().then(() => process.exit(0)).catch((error) => {
  console.error("Test call failed:", error.response ? describeSpekoError(error) : error.message);
  if (error.response?.data?.code === "DESTINATION_REQUIRES_CARD") {
    console.error("Speko needs a one-time top-up (from $5) before calling numbers outside the US/Canada.");
  }
  process.exit(1);
});
