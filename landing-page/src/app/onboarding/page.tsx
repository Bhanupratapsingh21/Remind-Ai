"use client";

import React, { useState, useEffect } from "react";
import { VoicePicker } from "@/components/VoicePicker";
import { TonePicker } from "@/components/TonePicker";
import { DEFAULT_TONE, DEFAULT_VOICE, voiceForTone } from "@/lib/voices";
import { useRouter } from "next/navigation";
import { useAppDispatch, useAppSelector } from "@/store";
import { updateUser, setOnboarded } from "@/store/slices/authSlice";
import api from "@/lib/api";
import { toast } from "sonner";
import { AuthShell } from "@/components/site/AuthShell";
import {
  Phone,
  Clock,
  Sparkles,
  ArrowRight,
  Loader2,
  Check,
  ShieldCheck,
} from "lucide-react";

const REFERRAL_OPTIONS = [
  { id: "Friend invite", label: "A friend sent me a Remind call" },
  { id: "X", label: "X / Twitter", badge: "Popular" },
  { id: "Instagram", label: "Instagram" },
  { id: "Friends & Family", label: "Friends & Family" },
  { id: "Reddit", label: "Reddit" },
  { id: "Google", label: "Google Search" },
  { id: "ChatGPT / AI", label: "ChatGPT or AI Tools" },
  { id: "Other", label: "Other / Word of Mouth" },
];

function storedReferral(): string | null {
  try {
    return localStorage.getItem("remind_ref");
  } catch {
    return null;
  }
}

export default function OnboardingPage() {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { isAuthenticated, user } = useAppSelector((state) => state.auth);

  // If already onboarded, send to dashboard
  useEffect(() => {
    if (isAuthenticated && user?.isOnboarded) {
      router.push("/dashboard");
    }
  }, [isAuthenticated, user, router]);

  const [onboardingStep, setOnboardingStep] = useState<1 | 2 | 3>(1);

  // Form states
  const [referralSource, setReferralSource] = useState("");
  const [countryCode, setCountryCode] = useState("+91");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [preferredVoice, setPreferredVoice] = useState(DEFAULT_VOICE);
  const [callTone, setCallTone] = useState<string>(DEFAULT_TONE);
  const [timezone, setTimezone] = useState("UTC");
  const [submitting, setSubmitting] = useState(false);

  // Auto-detect timezone
  useEffect(() => {
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (detected) setTimezone(detected);
    } catch {
      setTimezone("UTC");
    }
  }, []);

  const handleFinishOnboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    const fullPhone = `${countryCode}${phoneNumber.replace(/\D/g, "")}`;

    if (!phoneNumber || phoneNumber.trim().length < 7) {
      toast.error("Please enter a valid phone number for voice calls.");
      return;
    }

    setSubmitting(true);

    try {
      const res = await api.post("/auth/onboard", {
        // Arriving through a friend's invite link (invite/[token] stores it) is recorded as that, so the loop is measurable
        referralSource: storedReferral() === "Friend invite" ? "Friend invite" : referralSource || "Other",
        phone: fullPhone,
        timezone,
        preferredVoice,
        callTone,
      });

      const updated = res.data.data.user;
      dispatch(updateUser(updated));
      dispatch(setOnboarded(true));

      toast.success("Welcome aboard! Your agent is ready.");
      router.push("/dashboard");
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to save onboarding preferences.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell tagline="Let's set up your agent.">
      <h1 className="font-display text-4xl tracking-[-0.03em] text-zinc-950">Personalize your setup</h1>
      <p className="mt-1 font-serif text-[15px] text-zinc-500">
        Step {onboardingStep} of 3 · Setting up your personal AI voice caller
      </p>
      <div className="mb-8 mt-4 flex gap-1.5">
        {[1, 2, 3].map((n) => (
          <span
            key={n}
            className={`h-1.5 flex-1 rounded-full transition-colors ${n <= onboardingStep ? "bg-zinc-950" : "bg-zinc-200"}`}
          />
        ))}
      </div>

      {/* ================= QUESTION 1: REFERRAL ================= */}
      {onboardingStep === 1 && (
        <div className="space-y-5">
          <div>
            <h3 className="font-display text-2xl tracking-[-0.02em] text-neutral-900">
              How did you discover Remind?
            </h3>
            <p className="text-xs text-neutral-500 mt-0.5">
              Helps us know where our early members are coming from.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {REFERRAL_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setReferralSource(opt.id)}
                className={`p-3.5 rounded-2xl border text-left flex items-center justify-between text-xs sm:text-sm transition-all cursor-pointer ${
                  referralSource === opt.id
                    ? "border-zinc-950 bg-amber-50/50 font-medium text-neutral-900 shadow-xs"
                    : "border-neutral-200 hover:border-neutral-300 text-neutral-700 bg-white"
                }`}
              >
                <span>{opt.label}</span>
                {referralSource === opt.id && (
                  <Check className="h-4 w-4 text-[#151515] shrink-0" />
                )}
              </button>
            ))}
          </div>

          <div className="pt-3 flex justify-end">
            <button
              type="button"
              disabled={!referralSource}
              onClick={() => setOnboardingStep(2)}
              className="inline-flex justify-center items-center gap-2 rounded-full bg-[#18181b] px-6 py-2.5 text-sm font-medium text-white hover:bg-black active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 shadow-sm"
            >
              Continue
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* ================= QUESTION 2: PHONE NUMBER ================= */}
      {onboardingStep === 2 && (
        <div className="space-y-5">
          <div>
            <h3 className="font-display text-2xl tracking-[-0.02em] text-neutral-900">
              Where should Remind call you?
            </h3>
            <p className="text-xs text-neutral-500 mt-0.5">
              Our AI agent dials this number at your exact scheduled reminder times.
            </p>
          </div>

          <div>
            <label className="block text-xs font-mono uppercase tracking-wider text-neutral-500 mb-1.5">
              Mobile Phone Number
            </label>
            <div className="flex gap-2">
              <select
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                className="rounded-2xl border border-neutral-300 px-3 py-3 text-sm bg-white text-[#151515] focus:outline-none focus:border-neutral-900"
              >
                <option value="+1">🇺🇸 +1 (US/CA)</option>
                <option value="+91">🇮🇳 +91 (IN)</option>
                <option value="+44">🇬🇧 +44 (UK)</option>
                <option value="+61">🇦🇺 +61 (AU)</option>
                <option value="+49">🇩🇪 +49 (DE)</option>
                <option value="+33">🇫🇷 +33 (FR)</option>
                <option value="+81">🇯🇵 +81 (JP)</option>
              </select>
              <div className="relative flex-1">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-neutral-400">
                  <Phone className="h-4 w-4" />
                </div>
                <input
                  type="tel"
                  required
                  autoFocus
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="(555) 000-0000"
                  className="w-full rounded-2xl border border-neutral-300 pl-10 pr-3.5 py-3 text-sm text-[#151515] placeholder-neutral-400 focus:outline-none focus:border-neutral-900 transition-colors"
                />
              </div>
            </div>
          </div>

          {/* Privacy Guarantee */}
          <div className="p-4 bg-neutral-50 rounded-2xl border border-neutral-200/70 flex items-start gap-2.5 text-xs text-neutral-600">
            <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            <p>
              We treat your phone number with the highest privacy. It is exclusively used for
              triggering automated AI voice reminders.
            </p>
          </div>

          <div className="pt-2 flex justify-between items-center">
            <button
              type="button"
              onClick={() => setOnboardingStep(1)}
              className="rounded-full px-4 py-2 text-xs text-neutral-500 transition-colors hover:bg-zinc-100 hover:text-black"
            >
              Back
            </button>
            <button
              type="button"
              disabled={!phoneNumber.trim() || phoneNumber.trim().length < 6}
              onClick={() => setOnboardingStep(3)}
              className="inline-flex justify-center items-center gap-2 rounded-full bg-[#18181b] px-6 py-2.5 text-sm font-medium text-white hover:bg-black active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 shadow-sm"
            >
              Continue
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* ================= QUESTION 3: VOICE & TIMEZONE ================= */}
      {onboardingStep === 3 && (
        <form onSubmit={handleFinishOnboarding} className="space-y-5">
          <div>
            <h3 className="font-display text-2xl tracking-[-0.02em] text-neutral-900">
              Pick the voice that calls you
            </h3>
            <p className="text-xs text-neutral-500 mt-0.5">
              Tap play to hear each voice. You can change it anytime in Settings.
            </p>
          </div>

          <div>
            <p className="mb-2 text-sm font-medium text-neutral-900">Who should call you?</p>
            <TonePicker
              value={callTone}
              onChange={(id) => {
                setCallTone(id);
                setPreferredVoice((voice) => voiceForTone(voice, id));
              }}
            />
          </div>

          <VoicePicker value={preferredVoice} onChange={setPreferredVoice} tone={callTone} />

          {/* Timezone display */}
          <div className="flex items-center justify-between p-4 bg-neutral-50 rounded-2xl border border-neutral-200/70 text-xs">
            <div className="flex items-center gap-2 text-neutral-700">
              <Clock className="h-4 w-4 text-neutral-500" />
              <span>Detected Timezone:</span>
            </div>
            <span className="font-mono text-neutral-900 font-medium">{timezone}</span>
          </div>

          {/* Free plan confirmation */}
          <div className="p-4 bg-zinc-950 text-white rounded-2xl text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-medium">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              <span>Your free test call</span>
            </div>
            <p className="text-neutral-300 text-[11px]">
              Create one reminder and get a real call to try it. After that, Basic (₹199/month, 3
              reminders) or Pro (₹499/month, unlimited).
            </p>
          </div>

          <div className="pt-2 flex justify-between items-center">
            <button
              type="button"
              onClick={() => setOnboardingStep(2)}
              className="rounded-full px-4 py-2 text-xs text-neutral-500 transition-colors hover:bg-zinc-100 hover:text-black"
            >
              Back
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex justify-center items-center gap-2 rounded-full bg-[#18181b] px-6 py-2.5 text-sm font-medium text-white hover:bg-black active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 shadow-sm"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Setting Up...
                </>
              ) : (
                <>
                  Enter Dashboard
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </AuthShell>
  );
}
