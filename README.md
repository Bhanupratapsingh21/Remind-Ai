# Remind AI 🔔

> An AI calling agent that phones you at the time you set, talks you into actually doing the task, and acts on what you say: it marks the task done, reschedules it, cancels it or creates a new one, live on the call.

**Gemini runs the call.** Google Gemini is the brain of every conversation (understanding you, choosing what to do, calling the tools) and can be its voice too. The call runs on [Speko](https://speko.ai), which carries the phone line, speech-to-text and Gemini in one real-time pipeline.

Entry for the **End-to-End Calling Agent** track of the *Build with Gemini* mini hackathon at Google Cloud Community Days Udaipur 2026.

- **Live app:** [remind.bpss.in](https://remind.bpss.in)
- **Demo video:** [youtu.be/or4FOdsWBAs](https://youtu.be/or4FOdsWBAs)
- **Pitch deck:** [remind-ai-pitch.vercel.app](https://remind-ai-pitch.vercel.app) (source in [`pitch-deck/`](pitch-deck/), PDF: [`Remind-AI-Pitch-Deck.pdf`](pitch-deck/Remind-AI-Pitch-Deck.pdf))

---

## The problem

Notifications are easy to swipe away. A phone call isn't. Remind calls you like someone who cares: your Mummy, your Bhai, a strict boss or a calm assistant. It doesn't hang up until you've either done the task or agreed on when you will.

## What happens on a call

1. You create a reminder in the app ("Gym at 7 AM") and pick who calls you and in which voice.
2. At 7:00 the scheduler (BullMQ on Redis) places a phone call through Speko.
3. **Gemini** holds a live, real-time conversation in English or Hinglish, in the character you chose.
4. Based on what you say, Gemini calls one of Remind's tools, and the backend changes the reminder right away:

| You say | Gemini calls | What happens |
|---|---|---|
| "Haan, kar liya" / "Done" | `complete_reminder` | Task marked **COMPLETED**, repeats roll to the next date |
| "Call me in 20 minutes" / "Tomorrow at 9" | `snooze_reminder` | Task **rescheduled**, a new call is queued |
| "Drop it" | `cancel_reminder` | Task **CANCELLED**, pending calls removed |
| "What was this about?" | `get_reminder` | Reads back the task details |
| "Also remind me to call Rahul at 6" | `create_reminder` | A **new reminder** is created mid-call |

5. Gemini says goodbye and hangs up (`end_call`). The transcript, summary and outcome appear in your dashboard. If you didn't pick up, Remind retries on your schedule.

**Proof, not "haan haan":** strict characters (Mummy, Papa, Bhai) ask you a quick sum before they believe you're awake. Gemini checks the answer.

**Remind a friend:** send a reminder call to a friend. They accept an invite first, and the call says who sent it.

## How Gemini is used

| Part of the call | Model | Where it's set |
|---|---|---|
| Brain: conversation, decisions, tool calls | `gemini-3.8-flash`, failover to `gemini-3.7-flash` | `SPEKO_LLM`, pinned on every call in [`speko.service.ts`](backend/src/modules/speko/speko.service.ts) |
| Voice (Kore, Zephyr, Charon, Puck) | `gemini-3.8-flash-lite-tts` (Gemini voices are the default) | [`agent/voices.ts`](backend/src/modules/agent/voices.ts) |
| Prompt and tool definitions | n/a | [`agent/agent.prompt.ts`](backend/src/modules/agent/agent.prompt.ts) |

The model is pinned through Speko's router (`constraints.allowedProviders.llm`), so every call runs on Gemini. The ids come from Speko's provider catalog (`GET /v1/providers/known`). The samples for the four Gemini voices (`kore`, `zephyr`, `charon`, `puck` in `landing-page/public/voices/`) were generated with Gemini TTS through Speko. The other voices in the picker use other TTS providers on Speko.

Not everything on the call is Gemini: Speko's router picks the speech-to-text model, and Speko writes the post-call summary with its own analysis model. Gemini decides what happens on the call, and speaks it when a Gemini voice is chosen.

## Architecture

```mermaid
flowchart LR
  U[User] -- creates reminder --> W[Next.js app]
  W -- REST --> API[Express API]
  API --> DB[(MongoDB)]
  API --> Q[BullMQ on Redis]
  Q -- at the scheduled time --> API
  API -- dial with prompt, voice, Gemini pin --> S[Speko]
  S -- phone call --> P((User's phone))
  S <-- speech in and out --> G[Gemini brain and voice]
  G -- tool call --> S
  S -- signed webhook: tool --> API
  API -- result --> S
  S -- signed webhook: call report --> API
```

- **Backend** (`backend/`): Express + Prisma (MongoDB), BullMQ scheduler on Redis. Speko webhooks are verified with Standard Webhooks signatures. The reminder a tool acts on is resolved server-side from the call session, never taken from the model.
- **Frontend** (`landing-page/`): Next.js (App Router) + Tailwind CSS v4. Landing page, sign-up with email OTP, onboarding, dashboard, call history and transcripts, and settings for voice and character.

## Run it locally

Requirements: Node 22, a MongoDB database (Atlas works) and Redis.

```bash
npm install
docker run -d -p 6379:6379 redis:7          # the scheduler needs Redis
cp backend/.env.example backend/.env        # fill in DATABASE_URL, JWT_SECRET, SMTP or Brevo
npm --workspace=backend run prisma:db:push
npm run dev:backend                         # API on :5000
npm run dev:landing                         # app on :3000
```

**Without a Speko key** the app runs in mock mode: calls are logged instead of placed. To play out a call's result:

```bash
curl -X POST http://localhost:5000/api/webhooks/simulate -H "Content-Type: application/json" \
  -d '{"reminderId":"<id>","outcome":"DONE"}'     # or SNOOZE (with minutes), CANCEL, NO_ANSWER
```

**Real calls:**

1. Put `SPEKO_API_KEY` in `backend/.env` and expose the API over https (for example `ngrok http 5000`), then set `WEBHOOK_BASE_URL` to that URL.
2. `npm --workspace=backend run speko:setup` creates the agent, registers the five tools and the call webhook, and prints `SPEKO_AGENT_ID` and `SPEKO_WEBHOOK_SECRET` for your `.env`.
3. To try one call without the app, run `npm --workspace=backend run speko:call -- +91XXXXXXXXXX desimom Kore`.

`GET /health` shows the Speko state and which Gemini model the calls use.

## Project layout

```
backend/src/
  modules/agent/      prompt, tool definitions, tool handlers, voices and characters
  modules/speko/      dialing (Gemini pin, voice), webhooks for tools and call events
  modules/calls/      attempts, retries, daily cap, reconciliation of lost reports
  modules/reminders/  reminders, repeats
  modules/invites/    "remind a friend" invites and opt-out
  queues/             BullMQ scheduler and worker
landing-page/src/     Next.js app
```

## Tech

Google Gemini (LLM and TTS) · Speko (real-time voice pipeline and telephony) · Node.js, Express, TypeScript · Prisma + MongoDB · BullMQ + Redis · Next.js + Tailwind CSS
