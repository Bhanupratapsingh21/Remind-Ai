"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import api from "@/lib/api";
import { useAppDispatch } from "@/store";
import { updateUser } from "@/store/slices/authSlice";
import { VoicePicker } from "@/components/VoicePicker";
import { TonePicker } from "@/components/TonePicker";
import { DEFAULT_TONE, findTone, findVoice, voiceForTone } from "@/lib/voices";

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
const to12h = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(2000, 0, 1, h || 0, m || 0).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};

/** Says the calling window in words and flags a likely AM/PM slip (e.g. "until 11:55" meaning 11:55 PM) */
function CallingWindowNote({ start, end }: { start: string; end: string }) {
  if (!start || !end) return null;
  const s = toMinutes(start);
  const e = toMinutes(end);
  const overnight = e <= s;
  const likelySlip = !overnight && e < 12 * 60;
  const pm = (() => {
    const [h, m] = end.split(":").map(Number);
    return `${String((h || 0) + 12).padStart(2, "0")}:${String(m || 0).padStart(2, "0")}`;
  })();
  return (
    <div className="-mt-2 space-y-1">
      <p className="text-[12px] text-neutral-600">
        We&apos;ll call you between <strong>{to12h(start)}</strong> and <strong>{to12h(end)}</strong>
        {overnight ? " (overnight)" : ""}. Reminders outside these hours ring when the window opens.
      </p>
      {likelySlip && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
          Calls stop at {to12h(end)} in the morning. Did you mean {to12h(pm)}? Switch the time to PM if so.
        </p>
      )}
    </div>
  );
}


const labelCls = "block text-xs font-mono uppercase tracking-wider text-neutral-500 mb-1.5";
const inputCls =
  "w-full rounded-2xl border border-zinc-200 px-3.5 py-2 text-sm text-[#151515] bg-white focus:outline-none focus:border-neutral-900";

interface SettingsForm {
  phone: string;
  timezone: string;
  callingStartTime: string;
  callingEndTime: string;
  preferredVoice: string;
  callTone: string;
  defaultMaxAttempts: number;
  defaultRetryInterval: number;
}

/** The settings form; the /settings page hosts it. `onDone` runs after saving or cancelling. */
export function SettingsPanel({ onDone }: { onDone: () => void }) {
  const dispatch = useAppDispatch();
  const [form, setForm] = useState<SettingsForm | null>(null);
  const [initialPhone, setInitialPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const timezones = useMemo(() => {
    try {
      return typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : undefined;
    } catch {
      return undefined;
    }
  }, []);

  useEffect(() => {
    api
      .get("/users/settings")
      .then((res) => {
        const u = res.data?.data?.user || {};
        setInitialPhone(u.phone || "");
        setForm({
          phone: u.phone || "",
          timezone: u.timezone || "Asia/Kolkata",
          callingStartTime: u.callingStartTime || "08:00",
          callingEndTime: u.callingEndTime || "22:00",
          preferredVoice: findVoice(u.preferredVoice).id,
          callTone: findTone(u.callTone || DEFAULT_TONE).id,
          defaultMaxAttempts: u.defaultMaxAttempts || 3,
          defaultRetryInterval: u.defaultRetryInterval || 10,
        });
      })
      .catch(() => setLoadFailed(true));
  }, []);

  const set = <K extends keyof SettingsForm>(key: K, value: SettingsForm[K]) =>
    setForm((f) => (f ? { ...f, [key]: value } : f));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (form.callingStartTime === form.callingEndTime) {
      toast.error("Calling hours need different start and end times.");
      return;
    }

    setSaving(true);
    try {
      const phone = form.phone.replace(/[^\d+]/g, "");
      await api.patch("/users/settings", {
        timezone: form.timezone,
        callingStartTime: form.callingStartTime,
        callingEndTime: form.callingEndTime,
        preferredVoice: form.preferredVoice,
        callTone: form.callTone,
        defaultMaxAttempts: Number(form.defaultMaxAttempts),
        defaultRetryInterval: Number(form.defaultRetryInterval),
        ...(phone && phone !== initialPhone ? { phone } : {}),
      });

      // Re-read so the stored, normalised phone number is what the dashboard shows
      const res = await api.get("/users/settings");
      const u = res.data?.data?.user || {};
      dispatch(
        updateUser({
          phone: u.phone,
          timezone: u.timezone,
          preferredVoice: u.preferredVoice,
          callTone: u.callTone || DEFAULT_TONE,
          callingStartTime: u.callingStartTime,
          callingEndTime: u.callingEndTime,
        })
      );
      toast.success("Settings saved.");
      onDone();
    } catch (err) {
      const message = (err as { response?: { data?: { message?: string } } }).response?.data?.message;
      toast.error(message || "Could not save settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
        {!form ? (
          <p className="py-10 text-center text-xs font-mono text-neutral-400">
            {loadFailed ? "Could not load your settings. Refresh the page to try again." : "Loading your settings..."}
          </p>
        ) : (
          <form onSubmit={handleSave} className="mt-6 space-y-4">
            <div>
              <label className={labelCls} htmlFor="settings-phone">
                Phone number (with country code)
              </label>
              <input
                id="settings-phone"
                type="tel"
                required
                value={form.phone}
                onChange={(e) => set("phone", e.target.value)}
                placeholder="+91 98765 43210"
                className={inputCls}
              />
              <p className="mt-1 text-[11px] text-neutral-400">Your agent calls this number.</p>
            </div>

            <div>
              <label className={labelCls} htmlFor="settings-timezone">
                Timezone
              </label>
              <input
                id="settings-timezone"
                list="settings-timezones"
                required
                value={form.timezone}
                onChange={(e) => set("timezone", e.target.value)}
                className={inputCls}
              />
              {timezones && (
                <datalist id="settings-timezones">
                  {timezones.map((tz) => (
                    <option key={tz} value={tz} />
                  ))}
                </datalist>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelCls} htmlFor="settings-start">
                  Calls from
                </label>
                <input
                  id="settings-start"
                  type="time"
                  required
                  value={form.callingStartTime}
                  onChange={(e) => set("callingStartTime", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls} htmlFor="settings-end">
                  Calls until
                </label>
                <input
                  id="settings-end"
                  type="time"
                  required
                  value={form.callingEndTime}
                  onChange={(e) => set("callingEndTime", e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>
            <CallingWindowNote start={form.callingStartTime} end={form.callingEndTime} />

            <div>
              <p className={labelCls}>Who calls you</p>
              <TonePicker
                value={form.callTone}
                onChange={(id) =>
                  setForm((f) => (f ? { ...f, callTone: id, preferredVoice: voiceForTone(f.preferredVoice, id) } : f))
                }
              />
            </div>

            <div>
              <p className={labelCls}>
                Voice <span className="normal-case tracking-normal text-neutral-400">· tap play to hear it</span>
              </p>
              <VoicePicker value={form.preferredVoice} onChange={(id) => set("preferredVoice", id)} tone={form.callTone} />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelCls} htmlFor="settings-attempts">
                  Call attempts
                </label>
                <input
                  id="settings-attempts"
                  type="number"
                  min={1}
                  max={10}
                  value={form.defaultMaxAttempts}
                  onChange={(e) => set("defaultMaxAttempts", Number(e.target.value))}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls} htmlFor="settings-interval">
                  Minutes between tries
                </label>
                <input
                  id="settings-interval"
                  type="number"
                  min={1}
                  max={120}
                  value={form.defaultRetryInterval}
                  onChange={(e) => set("defaultRetryInterval", Number(e.target.value))}
                  className={inputCls}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onDone}
                className="rounded-full px-4 py-2 text-xs text-neutral-500 hover:text-black transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-2xl bg-zinc-950 px-5 py-2.5 text-sm font-medium text-white hover:bg-black transition shadow-sm cursor-pointer disabled:opacity-60"
              >
                {saving ? "Saving..." : "Save settings"}
              </button>
            </div>
          </form>
        )}
    </div>
  );
}
