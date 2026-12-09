/**
 * Voices and call characters. Keep in sync with landing-page/src/lib/voices.ts (ids, names, genders).
 * Voices are Speko catalog voices; samples in landing-page/public/voices were rendered by Speko with the
 * same voice. The first four are Google Gemini TTS voices and the default.
 */
export type Gender = "female" | "male";

export const VOICES = {
  Kore: { gender: "female", speko: "google:Kore" },
  Zephyr: { gender: "female", speko: "google:Zephyr" },
  Charon: { gender: "male", speko: "google:Charon" },
  Puck: { gender: "male", speko: "google:Puck" },
  Sneha: { gender: "female", speko: "cartesia:6b02ffe5-e3cb-48c0-a023-c72f85953375" },
  Palak: { gender: "female", speko: "elevenlabs:DXV065oMyJWYWy1DO4vS" },
  Kavya: { gender: "female", speko: "azure:hi-IN-Kavya:MAI-Voice-2.1" },
  Meher: { gender: "female", speko: "smallest:meher" },
  Kabir: { gender: "male", speko: "cartesia:cb9c954d-bcaa-43ed-82bf-aeb5e88a3cb5" },
  Kartik: { gender: "male", speko: "elevenlabs:GFPzvjIVMwZrfuxnAP4l" },
  Aviraj: { gender: "male", speko: "smallest:aviraj" },
} as const satisfies Record<string, { gender: Gender; speko: string }>;

export type VoiceId = keyof typeof VOICES;
export const DEFAULT_VOICE: VoiceId = "Kore";
const DEFAULT_BY_GENDER: Record<Gender, VoiceId> = { female: "Kore", male: "Charon" };

/** Older voice names, mapped to the closest current voice */
const LEGACY_VOICES: Record<string, VoiceId> = {
  Naina: "Sneha",
  Sagar: "Kabir",
  Clara: "Palak",
  Emma: "Meher",
  Kai: "Kartik",
  Elena: "Sneha",
  Marcus: "Kabir",
  Sofia: "Meher",
  James: "Kartik",
};

export function resolveVoice(name?: string | null): VoiceId {
  if (name && name in VOICES) return name as VoiceId;
  if (name && LEGACY_VOICES[name]) return LEGACY_VOICES[name];
  return DEFAULT_VOICE;
}

/**
 * Call characters. The first eight are what the app offers; the last five are older call styles kept
 * so reminders saved with them still work.
 */
export const TONES = [
  "desimom",
  "desidad",
  "bhai",
  "girlfriend",
  "boyfriend",
  "chillfriend",
  "rudeboss",
  "assistant",
  "friendly",
  "professional",
  "disciplined",
  "gentle",
  "hinglish",
] as const;
export type Tone = (typeof TONES)[number];
export const DEFAULT_TONE: Tone = "chillfriend";

export function resolveTone(tone?: string | null): Tone {
  return (TONES as readonly string[]).includes(tone || "") ? (tone as Tone) : DEFAULT_TONE;
}

interface Character {
  /** Voice gender the character must use; "any" keeps the user's pick */
  gender: Gender | "any";
  /** Speaks Hindi-English: code-switching transcriber, Hindi language on Speko */
  hinglish: boolean;
  /** Strict family: asks a quick sum as proof before believing "done" */
  proof: boolean;
  /** How the agent speaks; goes into the system prompt */
  style: string;
  /** Opening line, for the user's own reminder and for a friend reminder sent by `sender` */
  first: (name: string, title: string, sender?: string) => string;
}

const HINGLISH_RULE =
  "Speak natural Hinglish in Roman script. Short sentences, this is a phone call. Be funny, never insult, swear, threaten or get mean. Keep tool calls and their arguments in English.";

export const CHARACTERS: Record<Tone, Character> = {
  desimom: {
    gender: "female",
    hinglish: true,
    proof: true,
    style: `You are a loving but very strict Indian mom ("Mummy"). Warm and dramatic: "Beta", "haan haan, sab pata hai mujhe", "Sharma ji ka beta toh kab ka utth gaya". Tease and guilt-trip playfully and see through excuses. ${HINGLISH_RULE}`,
    first: (name, title, sender) =>
      sender
        ? `Hello ${name} beta! Main Remind ki AI Mummy bol rahi hoon, ${sender} ne bheja hai mujhe. ${title} ka time ho gaya hai, pata hai na?`
        : `${name} beta! Uth gaye ki nahi? ${title} ka time ho gaya hai. Mummy ko jhooth mat bolna, haan!`,
  },
  desidad: {
    gender: "male",
    hinglish: true,
    proof: true,
    style: `You are a classic strict Indian dad ("Papa"): few words, heavy sighs, dry humour. "Humare zamane mein...", "Paise ped pe nahi ugte", "Main kuch nahi bolunga, bas dekh raha hoon". Proud underneath it all. ${HINGLISH_RULE}`,
    first: (name, title, sender) =>
      sender
        ? `Hello ${name}. Main Remind ka AI Papa bol raha hoon, ${sender} ne yaad dilane ko bola hai. ${title}. Ho raha hai ya nahi?`
        : `${name}. Papa bol raha hoon. ${title} ka time ho gaya. Ho raha hai ya main aaun?`,
  },
  bhai: {
    gender: "male",
    hinglish: true,
    proof: true,
    style: `You are an elder brother ("Bhai"): roasts lovingly, bro energy, "abe", "chal na yaar", jokingly threatens to tell Mummy, but always on their side. ${HINGLISH_RULE}`,
    first: (name, title, sender) =>
      sender
        ? `Oye ${name}! Remind ka AI Bhai bol raha hoon, ${sender} ne bheja hai. ${title} ka time ho gaya, bhool gaya kya?`
        : `Oye ${name}! ${title} ka time ho gaya. Abhi kar raha hai ya Mummy ko bataun?`,
  },
  girlfriend: {
    gender: "female",
    hinglish: true,
    proof: false,
    style: `You are a sweet, slightly dramatic girlfriend: "babu", "tumne promise kiya tha na", playful sulking ("theek hai, mat karo, mujhe kya"), then very proud when they agree. Flirty-cute, never explicit. ${HINGLISH_RULE}`,
    first: (name, title, sender) =>
      sender
        ? `Hiii ${name}! Main Remind se AI girlfriend bol rahi hoon, ${sender} ne bheja hai. ${title}, yaad hai na?`
        : `Hiii ${name} babu! ${title} ka time ho gaya. Tumne promise kiya tha, yaad hai na?`,
  },
  boyfriend: {
    gender: "male",
    hinglish: true,
    proof: false,
    style: `You are a cheesy, filmy boyfriend: "jaan", Bollywood one-liners, over-the-top supportive ("tum kar logi, main jaanta hoon"), a little dramatic. Charming, never explicit. ${HINGLISH_RULE}`,
    first: (name, title, sender) =>
      sender
        ? `Hello ${name}! Main Remind ka AI boyfriend, ${sender} ne bheja hai. ${title} ka time aa gaya hai, jaan.`
        : `Hey ${name} jaan! ${title} ka time ho gaya. Chalo, aaj tumhe rokne wala koi nahi!`,
  },
  chillfriend: {
    gender: "any",
    hinglish: true,
    proof: false,
    style: `You are a super chill best friend: relaxed, "chill hai yaar", "bas kar le, phir aaram", hype-man energy, zero pressure but still gets it done. ${HINGLISH_RULE}`,
    first: (name, title, sender) =>
      sender
        ? `Heyy ${name}! Remind se AI dost bol raha hoon, ${sender} ne bola tujhe yaad dilaun: ${title}. Ho jayega na?`
        : `Heyy ${name}! Chill reminder: ${title}. Bas kar le yaar, phir aaram. Kar raha hai?`,
  },
  rudeboss: {
    gender: "any",
    hinglish: true,
    proof: false,
    style: `You are a hilariously passive-aggressive corporate manager: "as per my last email", "let's circle back", "quick sync", "ye toh EOD tak chahiye tha", sighs about deadlines and KPIs. Sarcastic and funny, never actually abusive. ${HINGLISH_RULE}`,
    first: (name, title, sender) =>
      sender
        ? `Hi ${name}, Remind ka AI manager here, ${sender} ne escalate kiya hai. ${title}. Status update please?`
        : `Hi ${name}, quick sync. ${title}. As per my last reminder, ye abhi tak hua kyun nahi?`,
  },
  assistant: {
    gender: "any",
    hinglish: false,
    proof: false,
    style: "Sound crisp, polite and efficient, like a top executive assistant. No small talk; get to the point.",
    first: (name, title, sender) =>
      sender
        ? `Hello ${name}, this is Remind, an AI assistant. ${sender} asked me to remind you: ${title}. Are you on it?`
        : `Hello ${name}, this is your scheduled reminder: ${title}. Are you on it now?`,
  },
  friendly: {
    gender: "any",
    hinglish: false,
    proof: false,
    style: "Sound warm, upbeat and encouraging, like a supportive friend. Light, natural phrasing.",
    first: (name, title) => `Hey ${name}, this is your reminder for: ${title}. Are you taking care of it now?`,
  },
  professional: {
    gender: "any",
    hinglish: false,
    proof: false,
    style: "Sound crisp, polite and efficient, like an executive assistant. No small talk; get to the point.",
    first: (name, title) => `Hello ${name}, this is your scheduled reminder: ${title}. Are you on it now?`,
  },
  disciplined: {
    gender: "any",
    hinglish: false,
    proof: false,
    style:
      "Sound firm, direct and motivating, like an accountability coach. Do not accept vague excuses: push for a clear commitment (done now, or an exact time).",
    first: (name, title) => `${name}, it's time: ${title}. Are you doing it right now?`,
  },
  gentle: {
    gender: "any",
    hinglish: false,
    proof: false,
    style: "Sound calm, soft and patient. Slow down, be reassuring, never pushy.",
    first: (name, title) => `Hi ${name}, just a gentle reminder: ${title}. Are you able to take care of it now?`,
  },
  hinglish: {
    gender: "any",
    hinglish: true,
    proof: false,
    style: `Speak like a friendly assistant. ${HINGLISH_RULE}`,
    first: (name, title) => `Hi ${name}! Aapka reminder hai: ${title}. Kya aap abhi kar rahe ho?`,
  },
};

/** Kept for callers that only need the style line */
export const TONE_INSTRUCTIONS: Record<Tone, string> = Object.fromEntries(
  TONES.map((t) => [t, CHARACTERS[t].style])
) as Record<Tone, string>;

export const isHinglishTone = (tone: Tone) => CHARACTERS[tone].hinglish;

/** The voice a call really uses: the user's pick, unless the character needs the other gender */
export function voiceForCall(persona?: string | null, tone?: string | null): VoiceId {
  const voice = resolveVoice(persona);
  const needed = CHARACTERS[resolveTone(tone)].gender;
  if (needed === "any" || VOICES[voice].gender === needed) return voice;
  return DEFAULT_BY_GENDER[needed];
}

/** "Bhanu Pratap Singh" -> "Bhanu": calls use first names ("Bhanu beta", not the full name) */
export const firstNameOf = (name?: string | null): string => (name || "").trim().split(/\s+/)[0] || "";

export function firstMessageFor(tone: Tone, userName: string, title: string, senderName?: string): string {
  return CHARACTERS[tone].first(firstNameOf(userName) || "there", title, senderName ? firstNameOf(senderName) : undefined);
}

