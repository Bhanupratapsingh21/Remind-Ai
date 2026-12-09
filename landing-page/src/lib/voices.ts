/**
 * Voices and call characters. Keep ids, names and genders in sync with backend/src/modules/agent/voices.ts.
 * Samples in /public/voices were rendered by Speko with the exact voices used on calls.
 * The first four are Google Gemini voices.
 */
export interface VoiceOption {
  id: string;
  name: string;
  accent: string;
  gender: "Female" | "Male";
  vibe: string;
  sample: string;
}

export const VOICES: VoiceOption[] = [
  { id: "Kore", name: "Kore", accent: "Gemini · Multilingual", gender: "Female", vibe: "Warm and friendly", sample: "/voices/kore.wav" },
  { id: "Zephyr", name: "Zephyr", accent: "Gemini · Multilingual", gender: "Female", vibe: "Bright and upbeat", sample: "/voices/zephyr.wav" },
  { id: "Charon", name: "Charon", accent: "Gemini · Multilingual", gender: "Male", vibe: "Deep and calm", sample: "/voices/charon.wav" },
  { id: "Puck", name: "Puck", accent: "Gemini · Multilingual", gender: "Male", vibe: "Lively and expressive", sample: "/voices/puck.wav" },
  { id: "Sneha", name: "Sneha", accent: "Hindi · Indian", gender: "Female", vibe: "Warm and caring", sample: "/voices/sneha.wav" },
  { id: "Palak", name: "Palak", accent: "Hindi · Indian", gender: "Female", vibe: "Bright and lively", sample: "/voices/palak.wav" },
  { id: "Kavya", name: "Kavya", accent: "Hindi · Indian", gender: "Female", vibe: "Calm and clear", sample: "/voices/kavya.wav" },
  { id: "Meher", name: "Meher", accent: "Hindi · Indian", gender: "Female", vibe: "Young and quick", sample: "/voices/meher.wav" },
  { id: "Kabir", name: "Kabir", accent: "Hindi · Indian", gender: "Male", vibe: "Steady and firm", sample: "/voices/kabir.wav" },
  { id: "Kartik", name: "Kartik", accent: "Hindi · Indian", gender: "Male", vibe: "Friendly and easy", sample: "/voices/kartik.wav" },
  { id: "Aviraj", name: "Aviraj", accent: "Hindi · Indian", gender: "Male", vibe: "Deep and bold", sample: "/voices/aviraj.wav" },
];

export const DEFAULT_VOICE = "Kore";

/** Names saved by older versions of the app, mapped to the closest current voice */
const LEGACY_VOICES: Record<string, string> = {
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

/** Accepts current ids and names saved by older versions of the app */
export function findVoice(id?: string | null): VoiceOption {
  const key = id && LEGACY_VOICES[id] ? LEGACY_VOICES[id] : id;
  return VOICES.find((v) => v.id === key) || VOICES[0];
}

export type CharacterId =
  | "desimom"
  | "desidad"
  | "bhai"
  | "girlfriend"
  | "boyfriend"
  | "chillfriend"
  | "rudeboss"
  | "assistant";

export interface ToneOption {
  id: CharacterId;
  label: string;
  emoji: string;
  /** Avatar background */
  tint: string;
  /** Voice gender the character uses; "any" lets the user pick */
  gender: "female" | "male" | "any";
  description: string;
  /** What the character opens with (matches backend CHARACTERS[id].first) */
  example: string;
}

/** Call characters, in the order the pickers show them */
export const TONES: ToneOption[] = [
  {
    id: "desimom",
    label: "Desi Mom",
    emoji: "👩🏽‍🦱",
    tint: "#fde2e4",
    gender: "female",
    description: "Strict, loving Mummy. Wants proof before she believes you.",
    example: "Aarav beta! Uth gaye ki nahi? Gym ka time ho gaya hai. Mummy ko jhooth mat bolna, haan!",
  },
  {
    id: "desidad",
    label: "Desi Dad",
    emoji: "👨🏽‍🦳",
    tint: "#dbeafe",
    gender: "male",
    description: "Few words, heavy sighs, “humare zamane mein…”",
    example: "Aarav. Papa bol raha hoon. Gym ka time ho gaya. Ho raha hai ya main aaun?",
  },
  {
    id: "bhai",
    label: "Bhai",
    emoji: "🧔🏽",
    tint: "#dcfce7",
    gender: "male",
    description: "Roasts you, threatens to tell Mummy, always on your side.",
    example: "Oye Aarav! Gym ka time ho gaya. Abhi kar raha hai ya Mummy ko bataun?",
  },
  {
    id: "girlfriend",
    label: "Girlfriend",
    emoji: "👩🏻",
    tint: "#fce7f3",
    gender: "female",
    description: "Sweet, a little dramatic. “Tumne promise kiya tha na!”",
    example: "Hiii Aarav babu! Gym ka time ho gaya. Tumne promise kiya tha, yaad hai na?",
  },
  {
    id: "boyfriend",
    label: "Boyfriend",
    emoji: "🧑🏽",
    tint: "#ede9fe",
    gender: "male",
    description: "Cheesy, filmy, your biggest cheerleader.",
    example: "Hey Aarav jaan! Gym ka time ho gaya. Chalo, aaj tumhe rokne wala koi nahi!",
  },
  {
    id: "chillfriend",
    label: "Chill Friend",
    emoji: "😎",
    tint: "#fef3c7",
    gender: "any",
    description: "Zero pressure, all vibes. Still gets it done.",
    example: "Heyy Aarav! Chill reminder: gym. Bas kar le yaar, phir aaram. Kar raha hai?",
  },
  {
    id: "rudeboss",
    label: "Rude Manager",
    emoji: "👔",
    tint: "#e5e7eb",
    gender: "any",
    description: "Passive-aggressive corporate energy. “As per my last email…”",
    example: "Hi Aarav, quick sync. Gym. As per my last reminder, ye abhi tak hua kyun nahi?",
  },
  {
    id: "assistant",
    label: "Assistant",
    emoji: "🗂️",
    tint: "#e0f2fe",
    gender: "any",
    description: "Crisp and professional, in English.",
    example: "Hello Aarav, this is your scheduled reminder: strategy review. Are you on it now?",
  },
];

export const DEFAULT_TONE: CharacterId = "chillfriend";

/** Older call styles, shown as the closest character */
const LEGACY_TONES: Record<string, CharacterId> = {
  friendly: "chillfriend",
  hinglish: "chillfriend",
  professional: "assistant",
  disciplined: "rudeboss",
  gentle: "assistant",
};

export function findTone(id?: string | null): ToneOption {
  const key = id && LEGACY_TONES[id] ? LEGACY_TONES[id] : id;
  return TONES.find((t) => t.id === key) || TONES.find((t) => t.id === DEFAULT_TONE)!;
}

/** Voices a character can use (Mummy only gets female voices, Papa only male ones) */
export function voicesFor(tone?: string | null): VoiceOption[] {
  const gender = findTone(tone).gender;
  return gender === "any" ? VOICES : VOICES.filter((v) => v.gender.toLowerCase() === gender);
}

/** Keep the picked voice if the character allows it, else the character's first voice */
export function voiceForTone(voice: string | null | undefined, tone?: string | null): string {
  const allowed = voicesFor(tone);
  const current = findVoice(voice).id;
  return allowed.some((v) => v.id === current) ? current : allowed[0].id;
}

/** One shared <audio> so starting a sample stops whichever one was playing */
let current: HTMLAudioElement | null = null;

export function playSample(src: string, onEnd?: () => void): () => void {
  if (current) {
    current.pause();
    current.dispatchEvent(new Event("ended"));
  }
  const audio = new Audio(src);
  current = audio;
  const done = () => {
    audio.removeEventListener("ended", done);
    if (current === audio) current = null;
    onEnd?.();
  };
  audio.addEventListener("ended", done);
  audio.play().catch(done);
  return () => {
    audio.pause();
    done();
  };
}
