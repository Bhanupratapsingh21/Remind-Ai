"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { Copy, Check, Share2 } from "lucide-react";
import { findTone } from "@/lib/voices";

export interface InviteShare {
  token: string;
  senderName: string;
  friendName: string;
  title: string;
  scheduledAt: string;
  tone?: string | null;
}

export const inviteLink = (token: string) =>
  `${typeof window !== "undefined" ? window.location.origin : ""}/invite/${token}`;

/** The message the sender forwards; written to make the friend smile and tap the link */
function inviteMessage(invite: InviteShare): string {
  const when = new Date(invite.scheduledAt).toLocaleString([], {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
  const character = findTone(invite.tone);
  const caller = character.id === "assistant" ? "an AI assistant" : `an AI ${character.label} ${character.emoji}`;
  return [
    `${invite.friendName}! I've asked ${caller} to call you at ${when} so you actually "${invite.title}" 😄`,
    `Tap yes so the call can happen (no means no call, promise):`,
    inviteLink(invite.token),
  ].join("\n");
}

/** After creating a friend reminder: send the invite link by WhatsApp, the share sheet, or copy */
export function InviteShareModal({ invite, onClose }: { invite: InviteShare; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const message = inviteMessage(invite);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Select the text and copy it instead.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/30 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invite-share-title"
    >
      <div className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-2xl sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id="invite-share-title" className="text-lg font-medium tracking-tight text-[#151515]">
              Now send it to {invite.friendName}
            </h3>
            <p className="mt-1 text-[13px] text-neutral-500">
              The call only happens after they tap <strong>Yes, call me</strong> on the link.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-full text-neutral-400 transition hover:bg-zinc-100 hover:text-black"
          >
            ✕
          </button>
        </div>

        <pre className="mt-5 whitespace-pre-wrap break-words rounded-2xl bg-zinc-50 p-4 font-sans text-[13px] leading-relaxed text-zinc-700">
          {message}
        </pre>

        <div className="mt-5 grid gap-2">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1f9d55] px-5 py-3 text-[14px] font-medium text-white hover:bg-[#188247]"
          >
            Send on WhatsApp
          </a>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={copy}
              className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-zinc-200 px-4 py-2.5 text-[13px] font-medium text-zinc-700 hover:border-zinc-300"
            >
              {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              {copied ? "Copied" : "Copy message"}
            </button>
            <button
              type="button"
              disabled={!canShare}
              onClick={() => navigator.share({ text: message }).catch(() => undefined)}
              className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-zinc-200 px-4 py-2.5 text-[13px] font-medium text-zinc-700 hover:border-zinc-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Share2 className="h-4 w-4" /> Share
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
