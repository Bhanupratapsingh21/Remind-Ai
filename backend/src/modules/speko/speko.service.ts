import axios, { AxiosError } from "axios";
import type {
  CallDetail,
  CallReport,
  OrganizationBalance,
  VoiceDialParams,
  VoiceDialResult,
} from "@spekoai/sdk";
import { ENV } from "../../config/env";
import { redisClient } from "../../config/redis";
import { AgentPrompt, CallResponse, HANG_UP_TOOL, OutboundCallParams } from "../agent/agent.prompt";
import { VOICES, firstMessageFor, isHinglishTone, resolveTone, voiceForCall } from "../agent/voices";

/**
 * Speko session IDs are stored in ReminderAttempt.callId with this prefix, so the rest of the
 * call pipeline (daily cap, CONNECTED_CALL, reconciliation) keeps working and knows which provider to ask.
 */
export const SPEKO_CALL_PREFIX = "speko:";

export const isSpekoCallId = (id?: string | null): boolean => !!id && id.startsWith(SPEKO_CALL_PREFIX);
export const toSpekoCallId = (sessionId: string) => `${SPEKO_CALL_PREFIX}${sessionId}`;
export const toSessionId = (callId: string) => callId.slice(SPEKO_CALL_PREFIX.length);

const CALLER_NUMBER_KEY = "speko:caller-number";
/** Speko's shared outbound number, seen on the first calls; replaced by the real one after any call */
const SHARED_CALLER_NUMBER = "+14808639206";

/** TTS model per voice provider, as Speko's voice catalog (GET /v1/tts/voices, use_with.model) lists them */
const TTS_MODELS: Record<string, string> = {
  cartesia: "sonic-3.5",
  elevenlabs: "eleven_v3_conversational",
  azure: "MAI-Voice-2.1",
  smallest: "lightning_v3.1_pro",
  google: "gemini-3.8-flash-lite-tts",
  openai: "gpt-4o-mini-tts",
};

/** Voice vendor -> TTS provider id where they differ (Gemini voices are "google:Kore", the provider is "google-tts") */
const TTS_VENDORS: Record<string, string> = { google: "google-tts" };

/** Hard cap per call: a forgotten line must not bill for long */
const MAX_CALL_SECONDS = 240;

/** Mock calls (no SPEKO_API_KEY) are stored with this prefix and never sent to Speko */
export const SIM_CALL_PREFIX = "sim_";

const spekoHttp = () =>
  axios.create({
    baseURL: ENV.SPEKO_BASE_URL,
    headers: {
      Authorization: `Bearer ${ENV.SPEKO_API_KEY}`,
      "Content-Type": "application/json",
    },
    timeout: 15000,
  });

/** Speko's error body is { error, code, hint?, reason? }; make it one readable line */
export const describeSpekoError = (error: unknown): string => {
  const err = error as AxiosError<any>;
  const data = err.response?.data;
  if (!data) return err.message;
  const parts = [data.code, data.error, data.reason && `reason=${data.reason}`, data.hint].filter(Boolean);
  return `${err.response?.status} ${parts.join(" | ") || JSON.stringify(data)}`;
};

export class SpekoService {
  /** Without an API key calls are only logged (local development) */
  public static get isMock(): boolean {
    return !ENV.SPEKO_API_KEY;
  }

  /**
   * The brain of every call: Gemini, pinned through Speko's router. `SPEKO_LLM` is a comma-separated
   * list of "<vendor>:<model>" ids from GET /v1/providers/known; the first is preferred and Speko fails
   * over to the next ones.
   */
  public static llmPins(): string[] {
    return ENV.SPEKO_LLM.split(",").map((id) => id.trim()).filter(Boolean);
  }

  /**
   * Voice fields for a dial. Speko only speaks with a voice whose provider is allowed in
   * constraints.allowedProviders.tts ("<provider>:<model>"), so a catalog voice like
   * "cartesia:<id>" also pins its provider's model. Models are the ones the voice catalog lists.
   */
  public static pipelineParams(persona?: string | null, tone?: string | null): Pick<VoiceDialParams, "voice" | "constraints"> {
    const voice = this.voiceFor(persona, tone);
    if (!voice) return {};
    const provider = voice.split(":")[0];
    const model = ENV.SPEKO_TTS_MODEL || TTS_MODELS[provider];
    const llm = this.llmPins();
    // Catalog voices are "<voice vendor>:<id>"; the TTS pin uses the provider id from GET /v1/providers/known
    const tts = model ? [`${TTS_VENDORS[provider] || provider}:${model}`] : undefined;
    if (!llm.length && !tts) return { voice };
    return { voice, constraints: { allowedProviders: { ...(llm.length ? { llm } : {}), ...(tts ? { tts } : {}) } } };
  }

  /** Speko voice id for a call: the picked voice, switched to the character's gender when needed */
  public static voiceFor(persona?: string | null, tone?: string | null): string {
    return VOICES[voiceForCall(persona, tone)].speko || ENV.SPEKO_VOICE;
  }

  public static languageFor(tone?: string | null): string {
    return isHinglishTone(resolveTone(tone)) ? ENV.SPEKO_HINGLISH_LANGUAGE : ENV.SPEKO_LANGUAGE;
  }

  /**
   * Place a reminder call. The agent (SPEKO_AGENT_ID) holds the tools; the prompt, greeting and
   * language are set per call. Returns the stored call ID (prefixed session ID).
   */
  public static async createOutboundCall(params: OutboundCallParams): Promise<CallResponse> {
    const tone = resolveTone(params.tone);
    if (this.isMock) {
      const id = `${SIM_CALL_PREFIX}${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      console.log(`📞 [Speko mock] Would call ${params.phoneNumber} about "${params.title}" (${tone}). Call id ${id}`);
      return { id, status: "queued", isMock: true };
    }
    const body: VoiceDialParams = {
      to: params.phoneNumber,
      agentId: ENV.SPEKO_AGENT_ID,
      intent: { language: this.languageFor(tone), optimizeFor: "latency" },
      systemPrompt: AgentPrompt.buildPrompt(params, HANG_UP_TOOL),
      firstMessage: firstMessageFor(tone, params.userName, params.title, params.senderName || undefined),
      timezone: params.timezone,
      maxDurationSeconds: MAX_CALL_SECONDS,
      metadata: {
        reminderId: params.reminderId,
        userId: params.userId,
        attemptNumber: params.attemptNumber,
      },
      ...(ENV.SPEKO_FROM_NUMBER ? { from: ENV.SPEKO_FROM_NUMBER } : {}),
      ...this.pipelineParams(params.voicePersona, tone),
    };

    try {
      // No Idempotency-Key: a FAILED attempt is redialled under the same number, and a replayed
      // response (e.g. an old 402) would stop the phone from ringing. The attempt row prevents doubles.
      const { data } = await spekoHttp().post<VoiceDialResult>("/v1/sessions/phone", body);
      console.log(`📞 [SpekoService] Dialing ${data.to} from ${data.from} (session ${data.sessionId})`);
      // Remember the number calls really come from, for the dashboard's "save this number" card
      if (data.from) redisClient.set(CALLER_NUMBER_KEY, data.from).catch(() => undefined);
      return { id: toSpekoCallId(data.sessionId), status: data.status, isMock: false };
    } catch (error) {
      const detail = describeSpekoError(error);
      console.error("❌ [SpekoService] Failed to create outbound call:", detail);
      throw new Error(`Speko outbound call failed: ${detail}`);
    }
  }

  /** The number Speko calls come from: a configured workspace number, else the last one seen */
  public static async callerNumber(): Promise<string> {
    if (ENV.SPEKO_FROM_NUMBER) return ENV.SPEKO_FROM_NUMBER;
    try {
      const seen = await Promise.race([
        redisClient.get(CALLER_NUMBER_KEY),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      return seen || SHARED_CALLER_NUMBER;
    } catch {
      return SHARED_CALLER_NUMBER;
    }
  }

  public static async getCall(sessionId: string): Promise<CallDetail> {
    const { data } = await spekoHttp().get<CallDetail>(`/v1/calls/${encodeURIComponent(sessionId)}`);
    return data;
  }

  public static async getBalance(): Promise<OrganizationBalance> {
    const { data } = await spekoHttp().get<OrganizationBalance>("/v1/credits/balance");
    return data;
  }

  /**
   * Map a Speko call report to an attempt status. `outcome` values come from Speko's session filter enum:
   * completed, no_answer, voicemail, caller_abandoned, busy, declined, invalid_number,
   * carrier_rejected, not_connected, failed.
   */
  public static mapOutcome(outcome?: string | null, answered?: boolean | null): string {
    switch ((outcome || "").toLowerCase()) {
      case "completed":
        return answered === false ? "NO_ANSWER" : "COMPLETED";
      case "voicemail":
        return "VOICEMAIL";
      case "busy":
        return "BUSY";
      case "no_answer":
      case "declined":
      case "caller_abandoned":
        return "NO_ANSWER";
      case "invalid_number":
      case "carrier_rejected":
      case "not_connected":
      case "failed":
        return "FAILED";
      default:
        return answered ? "COMPLETED" : "NO_ANSWER";
    }
  }

  /** Speko transcripts are entries; store them as "AI: ... / User: ..." lines */
  public static formatTranscript(transcript: unknown): string {
    if (typeof transcript === "string") return transcript;
    const entries = (transcript as CallReport["transcript"] | undefined)?.entries;
    if (!Array.isArray(entries)) return "";
    return entries
      .filter((e) => e.text && e.source !== "system")
      .map((e) => `${e.source === "agent" ? "AI" : "User"}: ${e.text}`)
      .join("\n");
  }

  /** Outcome of the startup check, reported on /health */
  public static setupStatus: {
    state: "mock" | "pending" | "ok" | "error";
    problems: string[];
    balanceUsd?: number;
    agentName?: string;
  } = { state: "pending", problems: [] };

  /** Startup sanity check: the key works, the agent exists, and the balance is readable */
  public static async verifySetup(): Promise<void> {
    if (this.isMock) {
      this.setupStatus = { state: "mock", problems: [] };
      console.log("📞 [SpekoService] SPEKO_API_KEY is empty: calls are only logged (mock mode).");
      return;
    }

    const problems: string[] = [];
    let balanceUsd: number | undefined;
    let agentName: string | undefined;

    if (!ENV.SPEKO_AGENT_ID) problems.push("SPEKO_AGENT_ID is not set (run npm run speko:setup); calls will fail.");
    if (!ENV.SPEKO_WEBHOOK_SECRET) problems.push("SPEKO_WEBHOOK_SECRET is not set; Speko webhooks will be rejected.");

    if (ENV.SPEKO_API_KEY) {
      try {
        balanceUsd = (await this.getBalance()).balanceUsd;
      } catch (error) {
        problems.push(`Could not read the Speko balance: ${describeSpekoError(error)}`);
      }
      if (ENV.SPEKO_AGENT_ID) {
        try {
          const { data } = await spekoHttp().get(`/v1/agents/${encodeURIComponent(ENV.SPEKO_AGENT_ID)}`);
          agentName = data?.name;
        } catch (error) {
          problems.push(`Could not load SPEKO_AGENT_ID: ${describeSpekoError(error)}`);
        }
      }
    }

    this.setupStatus = { state: problems.length ? "error" : "ok", problems, balanceUsd, agentName };
    problems.forEach((p) => console.error(`❌ [SpekoService] ${p}`));
    if (!problems.length) {
      console.log(`📞 [SpekoService] Agent "${agentName}" ready, brain ${this.llmPins().join(" > ") || "Speko default"}, balance $${balanceUsd}`);
    }
  }
}
