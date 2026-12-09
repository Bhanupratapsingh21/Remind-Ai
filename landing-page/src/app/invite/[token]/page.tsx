"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { toast } from "sonner";
import { Loader2, PhoneIncoming, CheckCircle2, XCircle, Clock, ArrowRight } from "lucide-react";
import { AuthShell } from "@/components/site/AuthShell";
import api from "@/lib/api";
import { findTone } from "@/lib/voices";

/** Where a signup came from; onboarding reads it (see REFERRAL_STORAGE_KEY there) */
const REFERRAL_STORAGE_KEY = "remind_ref";

interface Invite {
  senderName: string;
  friendName: string;
  title: string;
  scheduledAt: string;
  timezone: string;
  tone: string;
  toneLabel: string;
  maskedPhone: string;
  inviteStatus: "PENDING" | "ACCEPTED" | "DECLINED" | "EXPIRED";
  reminderStatus: string;
}

function formatWhen(iso: string, timeZone: string) {
  const d = new Date(iso);
  try {
    return d.toLocaleString([], { timeZone, weekday: "long", hour: "numeric", minute: "2-digit", day: "numeric", month: "short" });
  } catch {
    return d.toLocaleString();
  }
}

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [block, setBlock] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(REFERRAL_STORAGE_KEY, "Friend invite");
    } catch {
      // storage blocked; the referral just isn't recorded
    }
    api
      .get(`/invites/${token}`)
      .then((res) => {
        setInvite(res.data.data);
        setState("ready");
      })
      .catch(() => setState("missing"));
  }, [token]);

  const respond = async (action: "accept" | "decline") => {
    setBusy(action);
    try {
      const res = await api.post(`/invites/${token}/${action}`, action === "decline" ? { block } : {});
      setInvite(res.data.data);
      if (action === "accept") toast.success("Done! Your call is booked.");
    } catch (err) {
      const message = (err as { response?: { data?: { message?: string } } }).response?.data?.message;
      toast.error(message || "That didn't work. Try again.");
      const res = await api.get(`/invites/${token}`).catch(() => null);
      if (res) setInvite(res.data.data);
    } finally {
      setBusy(null);
    }
  };

  const signupCta = (
    <Link
      href="/signup?ref=friend-invite"
      className="mt-6 inline-flex items-center gap-2 rounded-2xl bg-zinc-950 px-5 py-3 text-[14px] font-medium text-white hover:bg-zinc-800"
    >
      Get your own reminder calls, first one free <ArrowRight className="h-4 w-4" />
    </Link>
  );

  return (
    <AuthShell tagline="Your friend thinks you need a nudge." footer="Remind · AI reminder calls">
      {state === "loading" && (
        <div className="flex justify-center py-16 text-zinc-400">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      )}

      {state === "missing" && (
        <div>
          <h1 className="font-display text-3xl tracking-[-0.03em] text-zinc-950">This invite link isn&apos;t valid</h1>
          <p className="mt-3 text-[15px] text-zinc-600">It may have been deleted. Ask your friend to send a new one.</p>
          {signupCta}
        </div>
      )}

      {state === "ready" && invite && (
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1 text-[12px] font-medium text-amber-800">
            <PhoneIncoming className="h-3.5 w-3.5" /> Reminder call request
          </div>

          <h1 className="mt-4 font-display text-3xl leading-[1.1] tracking-[-0.03em] text-zinc-950 sm:text-4xl">
            {invite.senderName} wants Remind to call you, {invite.friendName}
          </h1>

          <div className="mt-6 space-y-3 rounded-3xl border border-zinc-200 bg-zinc-50/60 p-5 text-[14px] text-zinc-700">
            <p>
              <span className="text-zinc-500">The reminder:</span>{" "}
              <span className="font-medium text-zinc-950">{invite.title}</span>
            </p>
            <p className="flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-zinc-400" />
              {formatWhen(invite.scheduledAt, invite.timezone)}
            </p>
            <p>
              <span className="text-zinc-500">Who calls:</span> an AI voice in the{" "}
              <span className="font-medium text-zinc-950">{invite.toneLabel}</span> style
            </p>
            <p className="font-serif italic text-zinc-600">
              “{findTone(invite.tone).example.replace("Aarav", invite.friendName)}”
            </p>
            <p className="text-[12px] text-zinc-500">
              To {invite.maskedPhone}. At most two tries. {invite.senderName} can see what was said on the call.
            </p>
          </div>

          {invite.inviteStatus === "PENDING" && invite.reminderStatus === "AWAITING_FRIEND" && (
            <>
              <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="button"
                  onClick={() => respond("accept")}
                  disabled={!!busy}
                  className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-zinc-950 px-5 py-3 text-[14px] font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
                >
                  {busy === "accept" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Yes, call me
                </button>
                <button
                  type="button"
                  onClick={() => respond("decline")}
                  disabled={!!busy}
                  className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-zinc-200 bg-white px-5 py-3 text-[14px] font-medium text-zinc-700 hover:border-zinc-300 disabled:opacity-60"
                >
                  {busy === "decline" ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                  No thanks
                </button>
              </div>
              <label className="mt-4 flex cursor-pointer items-start gap-2 text-[12px] text-zinc-500">
                <input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} className="mt-0.5" />
                If I say no: never let anyone send Remind calls to my number
              </label>
            </>
          )}

          {invite.inviteStatus === "ACCEPTED" && (
            <div className="mt-6">
              <p className="flex items-center gap-2 text-[15px] font-medium text-emerald-700">
                <CheckCircle2 className="h-5 w-5" /> You&apos;re booked. Keep your phone nearby!
              </p>
              <p className="mt-2 text-[14px] text-zinc-600">
                Changed your mind? Just tell the caller you don&apos;t want the call and it stops.
              </p>
              {signupCta}
            </div>
          )}

          {invite.inviteStatus === "DECLINED" && (
            <div className="mt-6">
              <p className="text-[15px] text-zinc-700">No problem, there won&apos;t be a call.</p>
              {signupCta}
            </div>
          )}

          {(invite.inviteStatus === "EXPIRED" ||
            (invite.inviteStatus === "PENDING" && invite.reminderStatus !== "AWAITING_FRIEND")) && (
            <div className="mt-6">
              <p className="text-[15px] text-zinc-700">
                This call time has passed. Ask {invite.senderName} to send a new one.
              </p>
              {signupCta}
            </div>
          )}
        </div>
      )}
    </AuthShell>
  );
}
