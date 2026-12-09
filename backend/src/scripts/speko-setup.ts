/**
 * One-time Speko setup: creates (or reuses) the Remind agent, registers the reminder tools on it,
 * and subscribes our call webhook. Safe to re-run: existing tools and the webhook are updated so they
 * all point at the current URLs and use the current secret.
 *
 *   npm run speko:setup
 *
 * Needs SPEKO_API_KEY and WEBHOOK_BASE_URL (the backend's public https origin) in backend/.env.
 */
import crypto from "crypto";
import axios from "axios";
import type {
  AgentCreateParams,
  AgentRow,
  AgentToolCreateParams,
  AgentToolRow,
  AgentToolUpdateParams,
  WebhookEndpoint,
  WebhookEndpointInput,
  WebhookEndpointUpdate,
} from "@spekoai/sdk";
import { ENV } from "../config/env";
import { AgentPrompt } from "../modules/agent/agent.prompt";
import { describeSpekoError } from "../modules/speko/speko.service";

const http = axios.create({
  baseURL: ENV.SPEKO_BASE_URL,
  headers: { Authorization: `Bearer ${ENV.SPEKO_API_KEY}`, "Content-Type": "application/json" },
  timeout: 20000,
});

async function main() {
  if (!ENV.SPEKO_API_KEY) throw new Error("Set SPEKO_API_KEY in backend/.env first.");
  const base = ENV.WEBHOOK_BASE_URL.replace(/\/$/, "");
  if (!base.startsWith("https://")) {
    throw new Error(`WEBHOOK_BASE_URL must be a public https URL Speko can reach (now "${base}").`);
  }
  const toolsUrl = `${base}/api/webhooks/speko/tools`;
  const eventsUrl = `${base}/api/webhooks/speko/events`;

  const secret = ENV.SPEKO_WEBHOOK_SECRET || crypto.randomBytes(16).toString("hex");
  if (!ENV.SPEKO_WEBHOOK_SECRET) {
    console.log(`Generated a webhook secret. Save it now in backend/.env:\n  SPEKO_WEBHOOK_SECRET=${secret}\n`);
  }

  // 1. Agent. The per-call prompt replaces this one; it only has to be valid.
  let agent: AgentRow;
  if (ENV.SPEKO_AGENT_ID) {
    agent = (await http.get<AgentRow>(`/v1/agents/${ENV.SPEKO_AGENT_ID}`)).data;
    console.log(`Using agent ${agent.id} (${agent.name})`);
  } else {
    const params: AgentCreateParams = {
      name: "Remind reminder caller",
      systemPrompt:
        "You call people to remind them about a task they scheduled. Keep it short, use the reminder tools, then say Goodbye and end the call.",
      intent: { language: ENV.SPEKO_LANGUAGE, optimizeFor: "latency" },
      maxDurationSeconds: 240,
    };
    agent = (await http.post<AgentRow>("/v1/agents", params)).data;
    console.log(`Created agent. Save it now in backend/.env:\n  SPEKO_AGENT_ID=${agent.id}\n`);
  }

  // 2. Tools: the five reminder tools, answered by /api/webhooks/speko/tools
  const existing = (await http.get<AgentToolRow[]>(`/v1/agents/${agent.id}/tools`)).data;
  for (const { function: fn } of AgentPrompt.getToolDefinitions()) {
    const source = { kind: "webhook" as const, url: toolsUrl, secret, timeoutMs: 4000 };
    const current = existing.find((t) => t.name === fn.name);
    if (current) {
      const update: AgentToolUpdateParams = { description: fn.description, parameters: fn.parameters, source };
      await http.patch(`/v1/agents/${agent.id}/tools/${current.id}`, update);
      console.log(`Updated tool ${fn.name}`);
    } else {
      const create: AgentToolCreateParams = {
        name: fn.name,
        description: fn.description,
        parameters: fn.parameters,
        source,
      };
      await http.post(`/v1/agents/${agent.id}/tools`, create);
      console.log(`Registered tool ${fn.name}`);
    }
  }

  // 3. Call webhook (status + end-of-call report) for this agent, signed with the same secret
  const hooks = (await http.get<{ data: WebhookEndpoint[] }>("/v1/webhooks")).data.data || [];
  const hook = hooks.find((h) => h.url === eventsUrl);
  const hookFields: WebhookEndpointUpdate & Pick<WebhookEndpointInput, "events"> = {
    events: ["call.status", "call.report"],
    allAgents: false,
    agentIds: [agent.id],
    signingSecretSource: "custom",
    signingSecret: secret,
  };
  if (hook) {
    await http.patch(`/v1/webhooks/${hook.id}`, hookFields);
    console.log(`Updated webhook ${eventsUrl}`);
  } else {
    const { authHeaders: _unused, ...fields } = hookFields;
    const create: WebhookEndpointInput = { ...fields, name: "Remind call events", url: eventsUrl };
    await http.post("/v1/webhooks", create);
    console.log(`Subscribed ${eventsUrl} to call.status and call.report`);
  }

  console.log("\nDone. Make sure backend/.env (and the server's environment) has:");
  console.log(`  SPEKO_AGENT_ID=${agent.id}`);
  console.log(`  SPEKO_WEBHOOK_SECRET=<the secret above>`);
}

main().then(() => process.exit(0)).catch((error) => {
  console.error("Speko setup failed:", error.response ? describeSpekoError(error) : error.message);
  process.exit(1);
});
