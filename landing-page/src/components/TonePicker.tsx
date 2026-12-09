"use client";

import React from "react";
import { TONES, findTone, type ToneOption } from "@/lib/voices";

/** Round avatar for a call character */
export function CharacterAvatar({ tone, size = 40 }: { tone: ToneOption; size?: number }) {
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full"
      style={{ width: size, height: size, background: tone.tint, fontSize: Math.round(size * 0.55) }}
    >
      {tone.emoji}
    </span>
  );
}

/** Call character picker: who calls you, with the line they open with */
export function TonePicker({ value, onChange }: { value?: string | null; onChange: (id: string) => void }) {
  const tone = findTone(value);
  return (
    <div>
      <div role="radiogroup" aria-label="Who calls" className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {TONES.map((t) => {
          const active = t.id === tone.id;
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(t.id)}
              className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl border px-2 py-2.5 text-center transition-colors ${
                active ? "border-zinc-950 bg-zinc-950 text-white" : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300"
              }`}
            >
              <CharacterAvatar tone={t} size={36} />
              <span className="text-[12px] font-medium leading-tight">{t.label}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[12px] text-zinc-500">{tone.description}</p>
      <p className="mt-1 font-serif text-[13px] italic text-zinc-600">“{tone.example}”</p>
    </div>
  );
}
