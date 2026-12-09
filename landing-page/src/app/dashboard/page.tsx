"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAppDispatch, useAppSelector } from "@/store";
import { logout } from "@/store/slices/authSlice";
import api from "@/lib/api";
import { toast } from "sonner";
import { AgentMascot } from "@/components/AgentMascot";
import { SiteNav } from "@/components/site/SiteNav";
import { CallerIdCard } from "@/components/CallerIdCard";
import { VoicePicker } from "@/components/VoicePicker";
import { TonePicker } from "@/components/TonePicker";
import { InviteShareModal, type InviteShare } from "@/components/InviteShareModal";
import { PlanPickerModal } from "@/components/billing/PlanPickerModal";
import { findVoice, findTone, voiceForTone } from "@/lib/voices";
import { planLabel } from "@/lib/plans";
import { describeCallTime, formatHours, heldUntil, type CallingHours } from "@/lib/callingHours";
import { MIN_LEAD_MINUTES, REPEAT_OPTIONS, defaultSlot, describeRepeat, toLocalInputs, type RepeatRule } from "@/lib/reminderForm";
import { updateUser } from "@/store/slices/authSlice";
import {
  Settings,
  PhoneCall,
  Plus,
  Clock,
  CheckCircle2,
  RotateCcw,
  LogOut,
  Volume2,
  ArrowUpRight,
  History,
  Trash2,
  Calendar,
  Moon,
  Pencil,
  Repeat,
  Lock,
  AlertCircle,
  PhoneForwarded,
  Users,
  Share2,
} from "lucide-react";

interface ReminderAttempt {
  id: string;
  attemptNumber: number;
  channel: string;
  status: string;
  callId?: string;
  startedAt?: string;
  answeredAt?: string;
  endedAt?: string;
  duration?: number;
  transcript?: string;
  failureReason?: string;
  userResponse?: string;
  createdAt: string;
}

interface ReminderItem {
  id: string;
  title: string;
  task?: string;
  description?: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  status:
    | "AWAITING_FRIEND"
    | "SCHEDULED"
    | "CALLING"
    | "ACKNOWLEDGED"
    | "COMPLETED"
    | "SNOOZED"
    | "MISSED"
    | "CANCELLED"
    | "FAILED";
  scheduledAt: string;
  timezone: string;
  notificationChannel: string;
  maxAttempts: number;
  retryIntervalMinutes: number;
  voicePersona?: string;
  repeat?: RepeatRule | null;
  repeatWeekday?: number | null;
  callTone?: string | null;
  recipientName?: string | null;
  recipientPhone?: string | null;
  inviteToken?: string | null;
  inviteStatus?: "PENDING" | "ACCEPTED" | "DECLINED" | "EXPIRED" | null;
  completedAt?: string;
  attempts?: ReminderAttempt[];
  createdAt: string;
  updatedAt: string;
}

/** Finished reminders: no calling, snoozing, completing or cancelling any more */
const isClosed = (status: string) => status === "COMPLETED" || status === "CANCELLED";

export default function DashboardPage() {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { user, isAuthenticated, isLoading } = useAppSelector((state) => state.auth);

  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [loadingReminders, setLoadingReminders] = useState(true);

  // Modals
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [planReason, setPlanReason] = useState<string | null>(null);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [selectedReminderForHistory, setSelectedReminderForHistory] = useState<ReminderItem | null>(null);

  // Create Reminder Form State
  const [newTitle, setNewTitle] = useState("");
  const [newDescription, setNewDescription] = useState("");
  // Local date/time (toISOString would give the UTC date, i.e. yesterday before 5:30 AM in India)
  const [newDate, setNewDate] = useState(() => defaultSlot().date);
  const [newTime, setNewTime] = useState(() => defaultSlot().time);
  const [newRepeat, setNewRepeat] = useState<"NONE" | RepeatRule>("NONE");
  const [editingId, setEditingId] = useState<string | null>(null);
  // Ticks so "too soon" re-evaluates while the form is open
  const [now, setNow] = useState(() => Date.now());
  const [newPriority, setNewPriority] = useState<"LOW" | "MEDIUM" | "HIGH" | "CRITICAL">("HIGH");
  const [newPersona, setNewPersona] = useState(() => findVoice(user?.preferredVoice).id);
  const [newMaxAttempts, setNewMaxAttempts] = useState(3);
  const [newRetryInterval, setNewRetryInterval] = useState(10);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // "Remind a friend": the call goes to someone else once they accept the invite link
  const [newFor, setNewFor] = useState<"me" | "friend">("me");
  const [friendName, setFriendName] = useState("");
  const [friendPhone, setFriendPhone] = useState("+91 ");
  const [newTone, setNewTone] = useState<string>(() => findTone(user?.callTone).id);
  const [shareInvite, setShareInvite] = useState<InviteShare | null>(null);
  /** Change who calls; the voice follows when the character needs the other gender (Mummy, Papa…) */
  const pickTone = (id: string) => {
    setNewTone(id);
    setNewPersona((voice) => voiceForTone(voice, id));
  };

  useEffect(() => {
    if (!showCreateModal) return;
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, [showCreateModal]);

  // Redirect unauthenticated or not-onboarded users
  useEffect(() => {
    if (!isLoading) {
      if (!isAuthenticated) {
        router.push("/login");
      } else if (user && !user.isOnboarded) {
        router.push("/onboarding");
      }
    }
  }, [isAuthenticated, isLoading, user, router]);

  // Fetch reminders from backend
  const fetchReminders = useCallback(async () => {
    try {
      setLoadingReminders(true);
      const res = await api.get("/reminders");
      if (res.data?.success) {
        setReminders(res.data.data || []);
      }
    } catch (err: any) {
      console.error("Failed to load reminders:", err);
      toast.error("Could not load reminders from server.");
    } finally {
      setLoadingReminders(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated && user?.isOnboarded) {
      fetchReminders();
    }
  }, [isAuthenticated, user?.isOnboarded, fetchReminders]);

  // Keep plan and subscription fields fresh (the saved user in localStorage can be stale). After a Dodo
  // checkout the plan flips via webhook, so poll briefly until it shows up.
  useEffect(() => {
    if (!isAuthenticated) return;
    const fromCheckout = new URLSearchParams(window.location.search).get("billing") === "success";
    let cancelled = false;
    const refresh = async (triesLeft: number) => {
      try {
        const res = await api.get("/auth/me");
        const fresh = res.data?.data?.user;
        if (cancelled || !fresh) return;
        dispatch(updateUser(fresh));
        const paid = fresh.plan === "BASIC" || fresh.plan === "PRO";
        if (fromCheckout && paid) {
          toast.success(`You're on ${planLabel(fresh.plan)}. Thanks for subscribing!`);
          window.history.replaceState(null, "", "/dashboard");
          return;
        }
        if (fromCheckout && triesLeft > 0) setTimeout(() => refresh(triesLeft - 1), 3000);
        else if (fromCheckout) {
          toast.info("Payment received. Your plan will update in a moment; refresh if it doesn't.");
          window.history.replaceState(null, "", "/dashboard");
        }
      } catch {
        // ignore; the saved user stays in place
      }
    };
    refresh(10);
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, dispatch]);

  const activeReminders = reminders.filter((r) =>
    ["AWAITING_FRIEND", "SCHEDULED", "CALLING", "SNOOZED"].includes(r.status)
  );
  const isPaid = user?.plan === "BASIC" || user?.plan === "PRO";
  const callingHours: CallingHours = {
    start: user?.callingStartTime || "08:00",
    end: user?.callingEndTime || "22:00",
    timeZone: user?.timezone || "Asia/Kolkata",
  };
  // Calls due outside calling hours are held by the server until the window opens
  const plannedAt = new Date(`${newDate}T${newTime}:00`);
  const plannedHeldUntil = isNaN(plannedAt.getTime()) ? null : heldUntil(plannedAt, callingHours);
  const plannedTooSoon = !isNaN(plannedAt.getTime()) && plannedAt.getTime() < now + MIN_LEAD_MINUTES * 60_000 - 15_000;
  const isPro = user?.plan === "PRO";
  const freeTestUsed = (user?.freeRemindersUsed || 0) >= 1;
  const isAtQuota =
    user?.plan === "PRO"
      ? false
      : user?.plan === "BASIC"
      ? activeReminders.length >= 3
      : freeTestUsed;
  const quotaMessage =
    user?.plan === "BASIC"
      ? "Basic includes 3 active reminders. Upgrade to Pro for unlimited."
      : "You've used your free test call. Choose a plan to keep getting reminder calls.";

  const handleLogout = async () => {
    try {
      await api.post("/auth/logout");
    } catch {
      // Continue even if backend call fails
    }
    dispatch(logout());
    toast.success("Signed out successfully.");
    router.push("/login");
  };

  const handleOpenCreateModal = () => {
    if (isAtQuota) {
      setPlanReason(quotaMessage);
      setShowUpgradeModal(true);
      return;
    }
    const slot = defaultSlot();
    setEditingId(null);
    setNewTitle("");
    setNewDescription("");
    setNewDate(slot.date);
    setNewTime(slot.time);
    setNewPriority("HIGH");
    setNewPersona(findVoice(user?.preferredVoice).id);
    setNewMaxAttempts(user?.defaultMaxAttempts || 3);
    setNewRetryInterval(user?.defaultRetryInterval || 10);
    setNewRepeat("NONE");
    setNewFor("me");
    setFriendName("");
    setFriendPhone(user?.phone?.startsWith("+1") ? "+1 " : "+91 ");
    pickTone(findTone(user?.callTone).id);
    setNow(Date.now());
    setShowCreateModal(true);
  };

  const handleOpenEdit = (reminder: ReminderItem) => {
    const local = toLocalInputs(new Date(reminder.scheduledAt));
    setEditingId(reminder.id);
    setNewTitle(reminder.title);
    setNewDescription(reminder.description || "");
    setNewDate(local.date);
    setNewTime(local.time);
    setNewPriority(reminder.priority);
    setNewPersona(findVoice(reminder.voicePersona).id);
    setNewMaxAttempts(reminder.maxAttempts);
    setNewRetryInterval(reminder.retryIntervalMinutes);
    setNewRepeat(reminder.repeat || "NONE");
    setNewFor("me");
    pickTone(findTone(reminder.callTone || user?.callTone).id);
    setNow(Date.now());
    setShowCreateModal(true);
  };

  const editingReminder = editingId ? reminders.find((r) => r.id === editingId) : undefined;
  // When editing, an unchanged time may already be in the past (e.g. a missed reminder); only a new time must be ahead
  const timeChanged = !editingReminder || new Date(editingReminder.scheduledAt).getTime() !== plannedAt.getTime();
  const blockTooSoon = plannedTooSoon && timeChanged;

  const handleCreateReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      toast.error("Please enter a task title.");
      return;
    }
    if (blockTooSoon) {
      toast.error(`Pick a time at least ${MIN_LEAD_MINUTES} minutes from now.`);
      return;
    }
    const forFriend = !editingId && newFor === "friend";
    if (forFriend && (!friendName.trim() || friendPhone.replace(/\D/g, "").length < 8)) {
      toast.error("Add your friend's name and phone number with the country code.");
      return;
    }

    try {
      setIsSubmitting(true);
      const scheduledDateTime = new Date(`${newDate}T${newTime}:00`);

      if (editingId) {
        const res = await api.patch(`/reminders/${editingId}`, {
          title: newTitle.trim(),
          description: newDescription.trim() || null,
          ...(timeChanged ? { scheduledAt: scheduledDateTime.toISOString() } : {}),
          priority: newPriority,
          voicePersona: newPersona,
          callTone: newTone,
          maxAttempts: Number(newMaxAttempts),
          retryIntervalMinutes: Number(newRetryInterval),
          repeat: newRepeat,
        });
        if (res.data?.success) {
          toast.success("Reminder updated.");
          setShowCreateModal(false);
          setEditingId(null);
          await fetchReminders();
        }
        return;
      }

      const payload = {
        title: newTitle.trim(),
        description: newDescription.trim() || undefined,
        scheduledAt: scheduledDateTime.toISOString(),
        timezone: user?.timezone || "Asia/Kolkata",
        priority: newPriority,
        voicePersona: newPersona,
        callTone: newTone,
        ...(forFriend
          ? { friend: { name: friendName.trim(), phone: friendPhone.replace(/[^\d+]/g, "") } }
          : newRepeat !== "NONE"
          ? { repeat: newRepeat }
          : {}),
        retryPolicy: {
          maxAttempts: Number(newMaxAttempts),
          retryIntervalMinutes: Number(newRetryInterval),
        },
      };

      const res = await api.post("/reminders", payload);
      if (res.data?.success && forFriend) {
        const created: ReminderItem = res.data.data;
        setShowCreateModal(false);
        setNewTitle("");
        setNewDescription("");
        setShareInvite({
          token: created.inviteToken!,
          senderName: user?.name || "",
          friendName: created.recipientName || friendName.trim(),
          title: created.title,
          scheduledAt: created.scheduledAt,
          tone: created.callTone,
        });
        if (!isPaid) dispatch(updateUser({ freeRemindersUsed: (user?.freeRemindersUsed || 0) + 1 }));
        await fetchReminders();
        return;
      }
      if (res.data?.success) {
        const held = heldUntil(scheduledDateTime, callingHours);
        if (held) {
          toast.info(
            `Scheduled. That's outside your calling hours, so we'll call ${describeCallTime(held, scheduledDateTime, callingHours.timeZone)}.`
          );
        } else {
          toast.success(`Voice call scheduled for ${scheduledDateTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}!`);
        }
        setShowCreateModal(false);
        setNewTitle("");
        setNewDescription("");
        if (!isPaid) dispatch(updateUser({ freeRemindersUsed: (user?.freeRemindersUsed || 0) + 1 }));
        await fetchReminders();
      }
    } catch (err: any) {
      const msg = err.response?.data?.message || "Failed to create reminder";
      if (err.response?.data?.code === "PLAN_LIMIT") {
        setShowCreateModal(false);
        setPlanReason(msg);
        setShowUpgradeModal(true);
      } else {
        toast.error(msg);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleTriggerTestCall = async (reminder: ReminderItem) => {
    try {
      toast.info(`Triggering immediate AI outbound call for "${reminder.title}"...`);
      const res = await api.post(`/reminders/${reminder.id}/retry`);
      if (res.data?.success) {
        toast.success("Calling you now. Pick up your phone!");
        await fetchReminders();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to trigger call");
    }
  };

  const handleMarkDone = async (id: string) => {
    try {
      const res = await api.post(`/reminders/${id}/complete`);
      if (res.data?.success) {
        toast.success("Reminder marked as COMPLETED!");
        await fetchReminders();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to complete reminder");
    }
  };

  const handleSnooze = async (id: string, minutes: number = 30) => {
    try {
      const res = await api.post(`/reminders/${id}/snooze`, { minutes });
      if (res.data?.success) {
        toast.success(`Snoozed for ${minutes} minutes!`);
        await fetchReminders();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to snooze reminder");
    }
  };

  const handleDelete = async (reminder: ReminderItem) => {
    const extra = reminder.repeat ? " It repeats, so all future calls stop too." : "";
    if (!confirm(`Delete "${reminder.title}"?${extra}`)) return;
    try {
      const res = await api.delete(`/reminders/${reminder.id}`);
      if (res.data?.success) {
        toast.success("Reminder deleted.");
        await fetchReminders();
        // Cancelling before any call gives a free test back; pick up the new count
        if (!isPaid) {
          const me = await api.get("/auth/me").catch(() => null);
          const fresh = me?.data?.data?.user;
          if (fresh) dispatch(updateUser(fresh));
        }
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to delete reminder");
    }
  };

  const handleOpenHistory = async (reminder: ReminderItem) => {
    try {
      const res = await api.get(`/reminders/${reminder.id}/attempts`);
      if (res.data?.success) {
        setSelectedReminderForHistory({
          ...reminder,
          attempts: res.data.data,
        });
        setShowHistoryModal(true);
      }
    } catch {
      setSelectedReminderForHistory(reminder);
      setShowHistoryModal(true);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas">
        <div className="flex flex-col items-center gap-3">
          <AgentMascot size={80} />
          <p className="text-xs font-mono text-neutral-400">Waking up your agent...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user?.isOnboarded) {
    return null;
  }

  return (
    <div className="min-h-screen bg-canvas text-ink antialiased">
      {/* TOP DASHBOARD NAVIGATION */}
      <SiteNav
        showLinks={false}
        right={
          <div className="flex items-center gap-3">
            {/* Active Phone Tag */}
            <div className="hidden md:flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 font-mono text-xs text-zinc-600 shadow-xs">
              <PhoneCall className="h-3.5 w-3.5 text-emerald-600" />
              <span>{user?.phone || "No phone linked"}</span>
            </div>

            {/* User Profile & Logout */}
            <div className="text-right hidden sm:block">
              <span className="text-xs font-medium text-ink block">{user?.name || "User"}</span>
              {user?.username && (
                <span className="text-[11px] font-mono text-neutral-400 block">@{user.username}</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => router.push("/settings")}
              title="Settings"
              className="flex items-center gap-1.5 rounded-xl border border-zinc-300 px-3 py-2 text-xs font-medium text-zinc-900 hover:bg-zinc-100 transition cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Settings</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              className="flex items-center gap-1.5 rounded-xl border border-zinc-900 px-3 py-2 text-xs font-medium text-zinc-900 hover:bg-zinc-100 transition cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        }
      />

      {/* PLAN BANNER */}
      <div className="mx-auto max-w-6xl px-4 pt-2 sm:px-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 rounded-[20px] bg-zinc-950 px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5 text-xs">
            <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
            <span className="font-semibold tracking-wide">{planLabel(user?.plan)} plan:</span>
            <span className="text-neutral-300 font-mono">
              {user?.plan === "PRO"
                ? "Unlimited reminders"
                : user?.plan === "BASIC"
                ? `${activeReminders.length}/3 active reminders`
                : freeTestUsed
                ? "Free test call used"
                : "1 free test call left"}
              {isPaid && user?.cancelAtPeriodEnd && user?.currentPeriodEnd
                ? ` · ends ${new Date(user.currentPeriodEnd).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`
                : ""}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowUpgradeModal(true)}
            className="text-[11px] font-medium text-amber-300 hover:text-amber-200 underline underline-offset-2 flex items-center gap-1 cursor-pointer"
          >
            <span>{user?.plan === "PRO" ? "Manage plan" : user?.plan === "BASIC" ? "Upgrade to Pro" : "Choose a plan"}</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>
      </div>

      <CallerIdCard />

      {/* MAIN DASHBOARD CONTENT */}
      <main className="mx-auto max-w-6xl px-4 py-4 sm:px-6">
        {/* Welcome Header */}
        <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-6 overflow-hidden rounded-[28px] bg-[linear-gradient(135deg,#a9c8ea_0%,#d8e3ef_50%,#f3dcc6_100%)] p-6 sm:p-8">
          <div className="pointer-events-none absolute -top-20 right-[25%] h-56 w-72 rounded-full bg-[radial-gradient(circle,rgba(255,206,150,.65),transparent_70%)] blur-2xl" />
          <div className="relative flex items-center gap-4">
            <AgentMascot size={72} className="hidden sm:block" />
            <div>
              <h1 className="font-display text-3xl sm:text-4xl tracking-[-0.03em] text-zinc-950">
                Good day, {user?.name || "there"}.
              </h1>
              <p className="mt-1 font-serif text-[15px] text-zinc-700">
                Your AI agent will call you the moment each reminder is due.
              </p>
            </div>
          </div>

          {/* Create Reminder CTA */}
          <button
            type="button"
            onClick={handleOpenCreateModal}
            className="relative inline-flex items-center justify-center gap-2 rounded-2xl bg-zinc-950 px-5 py-3 text-sm font-medium text-white hover:bg-zinc-800 transition-all cursor-pointer shadow-lg shadow-zinc-950/20 active:scale-95"
          >
            <Plus className="h-4 w-4" />
            New Voice Reminder
          </button>
        </div>

        {/* Stats Row */}
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-[28px] bg-tray p-3">
          <div className="bg-white p-5 rounded-[22px]">
            <span className="font-mono text-[11px] uppercase tracking-wider text-neutral-400">
              Active Reminders
            </span>
            <p className="mt-2 font-display text-2xl sm:text-3xl tracking-tight font-normal text-[#151515]">
              {activeReminders.length}
            </p>
            <p className="mt-1 text-xs text-neutral-500">Scheduled calls</p>
          </div>

          <div className="bg-white p-5 rounded-[22px]">
            <span className="font-mono text-[11px] uppercase tracking-wider text-neutral-400">
              Account Timezone
            </span>
            <p className="mt-2 font-display text-2xl sm:text-3xl tracking-tight font-normal text-neutral-800 truncate">
              {user?.timezone || "Asia/Kolkata"}
            </p>
            <p className="mt-1 text-xs text-neutral-500">Calling hours applied</p>
          </div>

          <div className="bg-white p-5 rounded-[22px]">
            <span className="font-mono text-[11px] uppercase tracking-wider text-neutral-400">
              Voice
            </span>
            <p className="mt-2 font-display text-2xl sm:text-3xl tracking-tight font-normal text-[#151515]">
              {findVoice(user?.preferredVoice).name}
            </p>
            <p className="mt-1 text-xs text-neutral-500">Your agent's voice</p>
          </div>

          <div className="bg-white p-5 rounded-[22px]">
            <span className="font-mono text-[11px] uppercase tracking-wider text-neutral-400">
              Calling hours
            </span>
            <p className="mt-2 font-display text-xl sm:text-2xl tracking-tight font-normal text-[#151515]">
              {formatHours(callingHours)}
            </p>
            <p className="mt-1 text-xs text-neutral-500">
              Calls only ring in this window.{" "}
              <button
                type="button"
                onClick={() => router.push("/settings")}
                className="cursor-pointer font-medium text-neutral-800 underline underline-offset-2"
              >
                Change
              </button>
            </p>
          </div>
        </div>

        {/* Reminders List Section */}
        <div className="mt-8">
          <div className="flex items-center justify-between mb-4 px-1">
            <h2 className="font-display text-2xl text-ink tracking-[-0.02em]">
              Reminders ({reminders.length})
            </h2>
            <button
              onClick={fetchReminders}
              className="rounded-xl px-3 py-1.5 text-xs text-neutral-500 hover:bg-white hover:text-black font-mono cursor-pointer flex items-center gap-1"
            >
              <RotateCcw className="h-3 w-3" />
              Refresh
            </button>
          </div>

          {loadingReminders ? (
            <div className="bg-white p-8 rounded-[28px] text-center text-xs text-neutral-400">
              Loading reminders...
            </div>
          ) : reminders.length === 0 ? (
            <div className="flex flex-col items-center bg-white p-12 rounded-[28px] text-center">
              <AgentMascot size={70} className="mb-2" />
              <p className="text-sm font-medium text-neutral-800">No voice reminders scheduled</p>
              <p className="text-xs text-neutral-500 mt-1">Click "New Voice Reminder" above to get started.</p>
            </div>
          ) : (
            <div className="space-y-2.5 rounded-[28px] bg-tray p-3">
              {reminders.map((reminder) => {
                const dateObj = new Date(reminder.scheduledAt);
                const timeFormatted = dateObj.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
                const dateFormatted = dateObj.toLocaleDateString([], { month: "short", day: "numeric" });
                const cardHeldUntil = ["SCHEDULED", "SNOOZED"].includes(reminder.status)
                  ? heldUntil(dateObj, callingHours)
                  : null;

                return (
                  <div
                    key={reminder.id}
                    className="group bg-white p-5 rounded-[22px] hover:shadow-[0_12px_32px_-18px_rgba(120,80,30,.35)] transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    {/* Left Task Info */}
                    <div className="flex items-start gap-4">
                      <div
                        className={`h-11 w-11 rounded-2xl flex items-center justify-center shrink-0 mt-0.5 ${
                          reminder.status === "COMPLETED"
                            ? "bg-emerald-50 text-emerald-600"
                            : reminder.status === "SNOOZED"
                            ? "bg-amber-50 text-amber-600"
                            : reminder.status === "MISSED" || reminder.status === "FAILED"
                            ? "bg-red-50 text-red-600"
                            : reminder.status === "CALLING"
                            ? "bg-blue-50 text-blue-600 animate-pulse"
                            : reminder.status === "AWAITING_FRIEND"
                            ? "bg-violet-50 text-violet-600"
                            : "bg-neutral-100 text-[#151515]"
                        }`}
                      >
                        {reminder.status === "COMPLETED" ? (
                          <CheckCircle2 className="h-5 w-5" />
                        ) : reminder.status === "SNOOZED" ? (
                          <RotateCcw className="h-5 w-5" />
                        ) : reminder.status === "MISSED" || reminder.status === "FAILED" ? (
                          <AlertCircle className="h-5 w-5" />
                        ) : reminder.status === "CALLING" ? (
                          <PhoneForwarded className="h-5 w-5" />
                        ) : reminder.recipientPhone ? (
                          <Users className="h-5 w-5" />
                        ) : (
                          <PhoneCall className="h-5 w-5" />
                        )}
                      </div>

                      <div>
                        <div className="flex items-center gap-2">
                          <h3
                            className={`text-sm sm:text-base font-medium tracking-tight text-[#151515] ${
                              reminder.status === "COMPLETED" ? "line-through text-neutral-400" : ""
                            }`}
                          >
                            {reminder.title}
                          </h3>
                          <span
                            className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full ${
                              reminder.priority === "CRITICAL"
                                ? "bg-red-100 text-red-700"
                                : reminder.priority === "HIGH"
                                ? "bg-amber-100 text-amber-700"
                                : "bg-neutral-100 text-neutral-600"
                            }`}
                          >
                            {reminder.priority}
                          </span>
                          <span
                            className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full ${
                              reminder.status === "COMPLETED"
                                ? "bg-emerald-100 text-emerald-800"
                                : reminder.status === "SNOOZED"
                                ? "bg-amber-100 text-amber-800"
                                : reminder.status === "MISSED"
                                ? "bg-rose-100 text-rose-800"
                                : reminder.status === "AWAITING_FRIEND"
                                ? "bg-violet-100 text-violet-800"
                                : "bg-blue-100 text-blue-800"
                            }`}
                          >
                            {reminder.status === "AWAITING_FRIEND"
                              ? "Waiting for OK"
                              : reminder.inviteStatus === "DECLINED"
                              ? "Declined"
                              : reminder.inviteStatus === "EXPIRED"
                              ? "Not answered"
                              : reminder.status}
                          </span>
                        </div>

                        {reminder.recipientPhone && (
                          <p className="mt-1 text-xs text-violet-700">
                            For {reminder.recipientName} · {findTone(reminder.callTone).label}
                            {reminder.status === "AWAITING_FRIEND" && " · rings once they accept your invite"}
                          </p>
                        )}
                        {reminder.description && (
                          <p className="mt-1 text-xs text-neutral-500 line-clamp-1">{reminder.description}</p>
                        )}

                        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-neutral-500">
                          <span className="flex items-center gap-1 font-mono">
                            <Clock className="h-3 w-3" />
                            <span>{timeFormatted}</span>
                          </span>
                          <span>•</span>
                          <span className="flex items-center gap-1 font-mono">
                            <Calendar className="h-3 w-3" />
                            <span>{dateFormatted}</span>
                          </span>
                          <span>•</span>
                          <span className="text-neutral-400 font-mono text-[11px]">
                            Voice: {findVoice(reminder.voicePersona).name}
                          </span>
                          <span>•</span>
                          <span className="text-neutral-400 font-mono text-[11px]">
                            Retries: {reminder.maxAttempts}x ({reminder.retryIntervalMinutes}m)
                          </span>
                          {reminder.repeat && (
                            <span className="flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] text-violet-700">
                              <Repeat className="h-3 w-3" />
                              {describeRepeat(reminder.repeat, reminder.repeatWeekday)}
                            </span>
                          )}
                          {cardHeldUntil && (
                            <span className="basis-full flex items-center gap-1 text-[11px] text-amber-700">
                              <Moon className="h-3 w-3" />
                              Outside your calling hours, so it will ring{" "}
                              {describeCallTime(cardHeldUntil, dateObj, callingHours.timeZone)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right Action Controls */}
                    <div className="flex items-center gap-2 pt-2 sm:pt-0 self-end sm:self-center">
                      <button
                        type="button"
                        onClick={() => handleOpenHistory(reminder)}
                        title="View Call Attempts & Transcripts"
                        className="rounded-full border border-neutral-200 px-3 py-1.5 text-xs text-neutral-600 hover:text-black hover:border-neutral-400 transition cursor-pointer flex items-center gap-1 bg-white shadow-xs"
                      >
                        <History className="h-3.5 w-3.5" />
                        <span>History</span>
                      </button>

                      {reminder.status === "AWAITING_FRIEND" && reminder.inviteToken && (
                        <button
                          type="button"
                          onClick={() =>
                            setShareInvite({
                              token: reminder.inviteToken!,
                              senderName: user?.name || "",
                              friendName: reminder.recipientName || "your friend",
                              title: reminder.title,
                              scheduledAt: reminder.scheduledAt,
                              tone: reminder.callTone,
                            })
                          }
                          className="rounded-full bg-violet-600 hover:bg-violet-700 text-white px-3 py-1.5 text-xs transition cursor-pointer flex items-center gap-1"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                          <span>Send invite</span>
                        </button>
                      )}

                      {!isClosed(reminder.status) && reminder.status !== "CALLING" && !reminder.recipientPhone && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleTriggerTestCall(reminder)}
                            title="Call right now"
                            className="rounded-full border border-neutral-300 px-3 py-1.5 text-xs text-neutral-700 hover:text-black hover:border-neutral-400 transition cursor-pointer flex items-center gap-1 bg-white shadow-xs"
                          >
                            <Volume2 className="h-3.5 w-3.5 text-emerald-600" />
                            <span>Call Now</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleSnooze(reminder.id, 30)}
                            title="Snooze 30 mins"
                            className="rounded-full bg-neutral-100 hover:bg-amber-50 hover:text-amber-800 text-neutral-700 px-3 py-1.5 text-xs transition cursor-pointer flex items-center gap-1"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>+30m</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleMarkDone(reminder.id)}
                            className="rounded-full bg-neutral-100 hover:bg-emerald-50 hover:text-emerald-700 text-neutral-700 px-3 py-1.5 text-xs transition cursor-pointer flex items-center gap-1"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Done</span>
                          </button>
                        </>
                      )}

                      {!isClosed(reminder.status) && reminder.status !== "CALLING" && !reminder.recipientPhone && (
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(reminder)}
                          title="Edit reminder"
                          aria-label={`Edit ${reminder.title}`}
                          className="rounded-full p-1.5 text-neutral-400 hover:text-neutral-900 transition cursor-pointer"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                      )}
                      {reminder.status !== "CALLING" && (
                        <button
                          type="button"
                          onClick={() => handleDelete(reminder)}
                          title="Delete reminder"
                          aria-label={`Delete ${reminder.title}`}
                          className="rounded-full p-1.5 text-neutral-400 hover:text-rose-600 transition cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {shareInvite && <InviteShareModal invite={shareInvite} onClose={() => setShareInvite(null)} />}

      {/* CREATE REMINDER MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/30 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-white rounded-[28px] p-6 sm:p-8 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-neutral-200">
              <h3 className="text-lg font-medium text-[#151515] tracking-tight">
                {editingId ? "Edit Reminder" : "New Voice Reminder"}
              </h3>
              <button
                type="button"
                aria-label="Close"
                onClick={() => {
                  setShowCreateModal(false);
                  setEditingId(null);
                }}
                className="grid h-8 w-8 place-items-center rounded-full text-neutral-400 hover:bg-zinc-100 hover:text-black transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateReminder} className="mt-6 space-y-4">
              {!editingId && (
                <div role="radiogroup" aria-label="Who gets the call" className="grid grid-cols-2 gap-1 rounded-2xl bg-zinc-100 p-1">
                  {(["me", "friend"] as const).map((who) => (
                    <button
                      key={who}
                      type="button"
                      role="radio"
                      aria-checked={newFor === who}
                      onClick={() => {
                        setNewFor(who);
                        if (who === "friend") {
                          pickTone("desimom");
                          setNewRepeat("NONE");
                          setNewMaxAttempts((n) => Math.min(n, 2));
                        } else {
                          pickTone(findTone(user?.callTone).id);
                        }
                      }}
                      className={`cursor-pointer rounded-xl px-3 py-2 text-[13px] font-medium transition ${
                        newFor === who ? "bg-white text-zinc-950 shadow-xs" : "text-zinc-500 hover:text-zinc-800"
                      }`}
                    >
                      {who === "me" ? "Call me" : "Remind a friend"}
                    </button>
                  ))}
                </div>
              )}

              {!editingId && newFor === "friend" && (
                <div className="space-y-3 rounded-2xl border border-violet-100 bg-violet-50/50 p-3.5">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="friend-name" className="block text-xs font-mono uppercase tracking-wider text-neutral-500 mb-1.5">
                        Friend&apos;s name
                      </label>
                      <input
                        id="friend-name"
                        type="text"
                        value={friendName}
                        onChange={(e) => setFriendName(e.target.value)}
                        placeholder="Priya"
                        maxLength={60}
                        className="w-full rounded-2xl border border-zinc-200 bg-white p-3 text-sm text-[#151515] placeholder-neutral-400 focus:outline-none focus:border-neutral-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="friend-phone" className="block text-xs font-mono uppercase tracking-wider text-neutral-500 mb-1.5">
                        Their phone
                      </label>
                      <input
                        id="friend-phone"
                        type="tel"
                        value={friendPhone}
                        onChange={(e) => setFriendPhone(e.target.value)}
                        placeholder="+91 98765 43210"
                        className="w-full rounded-2xl border border-zinc-200 bg-white p-3 text-sm text-[#151515] placeholder-neutral-400 focus:outline-none focus:border-neutral-900"
                      />
                    </div>
                  </div>
                  <p className="text-[12px] text-violet-900/80">
                    You&apos;ll get a link to send them. Nothing rings until they tap <strong>Yes, call me</strong>. It
                    uses your plan, at most two tries.
                  </p>
                </div>
              )}

              <div>
                <label className="block text-xs font-mono uppercase tracking-wider text-neutral-500 mb-1.5">
                  Task Title
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g., Review investor deck with Rahul"
                  className="w-full rounded-2xl border border-zinc-200 p-3 text-sm text-[#151515] placeholder-neutral-400 focus:outline-none focus:border-neutral-900 transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-mono uppercase tracking-wider text-neutral-500 mb-1.5">
                  Context / Description for Voice Agent (Optional)
                </label>
                <textarea
                  rows={2}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="e.g., Ask if the Q3 projections were updated and offer to reschedule if not finished."
                  className="w-full rounded-2xl border border-zinc-200 p-3 text-sm text-[#151515] placeholder-neutral-400 focus:outline-none focus:border-neutral-900 transition-colors"
                />
              </div>

              <p className="flex items-center gap-1.5 rounded-2xl bg-neutral-50 px-3.5 py-2.5 text-xs text-neutral-600">
                <Clock className="h-3.5 w-3.5 shrink-0 text-neutral-500" />
                <span>
                  Your calling hours are <strong>{formatHours(callingHours)}</strong>. Pick a time inside them and at least{" "}
                  {MIN_LEAD_MINUTES} minutes from now.
                </span>
              </p>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-mono uppercase tracking-wider text-neutral-500 mb-1.5">
                    Target Date
                  </label>
                  <input
                    type="date"
                    required
                    min={toLocalInputs(new Date(now)).date}
                    value={newDate}
                    onChange={(e) => setNewDate(e.target.value)}
                    className="w-full rounded-2xl border border-zinc-200 px-3.5 py-2 text-sm text-[#151515] focus:outline-none focus:border-neutral-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-mono uppercase tracking-wider text-neutral-500 mb-1.5">
                    Target Time
                  </label>
                  <input
                    type="time"
                    required
                    value={newTime}
                    onChange={(e) => setNewTime(e.target.value)}
                    className="w-full rounded-2xl border border-zinc-200 px-3.5 py-2 text-sm text-[#151515] focus:outline-none focus:border-neutral-900"
                  />
                </div>
              </div>

              {blockTooSoon && (
                <p role="alert" className="rounded-2xl bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                  That time is too soon or already passed. Pick a time at least {MIN_LEAD_MINUTES} minutes from now.
                </p>
              )}

              {newFor !== "friend" && (
              <div>
                <label
                  htmlFor="reminder-repeat"
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-neutral-500"
                >
                  Repeat
                  {!isPro && (
                    <span className="flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 font-sans text-[10px] normal-case tracking-normal text-violet-700">
                      <Lock className="h-2.5 w-2.5" /> Pro
                    </span>
                  )}
                </label>
                <select
                  id="reminder-repeat"
                  value={newRepeat}
                  onChange={(e) => {
                    const value = e.target.value as "NONE" | RepeatRule;
                    if (value !== "NONE" && !isPro) {
                      setPlanReason("Repeating reminders are part of Pro. Upgrade to get daily or weekly calls.");
                      setShowUpgradeModal(true);
                      return;
                    }
                    setNewRepeat(value);
                  }}
                  className="w-full rounded-2xl border border-zinc-200 bg-white px-3.5 py-2 text-sm text-[#151515] focus:border-neutral-900 focus:outline-none"
                >
                  {REPEAT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                      {o.value !== "NONE" && !isPro ? " (Pro)" : ""}
                    </option>
                  ))}
                </select>
                {newRepeat !== "NONE" && (
                  <p className="mt-1.5 text-[11px] text-neutral-500">
                    After each call (done or missed), the next one is scheduled automatically at the same time.
                  </p>
                )}
              </div>
              )}

              {plannedHeldUntil && (
                <div role="status" className="flex items-start gap-2.5 rounded-2xl bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
                  <Moon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <p>
                    That&apos;s outside your calling hours ({formatHours(callingHours)}), so we&apos;ll call{" "}
                    <strong>{describeCallTime(plannedHeldUntil, plannedAt, callingHours.timeZone)}</strong> instead.{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setShowCreateModal(false);
                        router.push("/settings");
                      }}
                      className="cursor-pointer font-medium underline underline-offset-2"
                    >
                      Change calling hours
                    </button>
                  </p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-mono uppercase tracking-wider text-neutral-500 mb-1.5">
                    Priority
                  </label>
                  <select
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value as any)}
                    className="w-full rounded-2xl border border-zinc-200 px-3.5 py-2 text-sm text-[#151515] focus:outline-none focus:border-neutral-900 bg-white"
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="CRITICAL">Critical</option>
                  </select>
                </div>

              </div>

              <div>
                <label className="block text-xs font-mono uppercase tracking-wider text-neutral-500 mb-1.5">
                  Who calls
                </label>
                <TonePicker value={newTone} onChange={pickTone} />
              </div>

              <div>
                <label className="block text-xs font-mono uppercase tracking-wider text-neutral-500 mb-1.5">
                  Voice <span className="normal-case tracking-normal text-neutral-400">· tap play to hear it</span>
                </label>
                <VoicePicker value={newPersona} onChange={setNewPersona} tone={newTone} />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-mono uppercase tracking-wider text-neutral-500 mb-1.5">
                    Max Retries if Unanswered
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={newFor === "friend" ? 2 : 5}
                    value={newMaxAttempts}
                    onChange={(e) => setNewMaxAttempts(Number(e.target.value))}
                    className="w-full rounded-2xl border border-zinc-200 px-3.5 py-2 text-sm text-[#151515] focus:outline-none focus:border-neutral-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-mono uppercase tracking-wider text-neutral-500 mb-1.5">
                    Retry Interval (Minutes)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={60}
                    value={newRetryInterval}
                    onChange={(e) => setNewRetryInterval(Number(e.target.value))}
                    className="w-full rounded-2xl border border-zinc-200 px-3.5 py-2 text-sm text-[#151515] focus:outline-none focus:border-neutral-900"
                  />
                </div>
              </div>

              <div className="pt-4 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-full px-5 py-2 text-xs font-medium text-neutral-600 hover:text-black transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || blockTooSoon}
                  className="rounded-2xl bg-zinc-950 px-6 py-2 text-xs sm:text-sm font-medium text-white hover:bg-black transition shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? "Saving..." : editingId ? "Save changes" : "Schedule Call"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CALL ATTEMPTS / HISTORY MODAL */}
      {showHistoryModal && selectedReminderForHistory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/30 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl bg-white rounded-[28px] p-6 sm:p-8 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-neutral-200">
              <div>
                <h3 className="text-lg font-medium text-[#151515]">
                  Call History: {selectedReminderForHistory.title}
                </h3>
                <p className="text-xs text-neutral-400 font-mono mt-0.5">
                  Priority: {selectedReminderForHistory.priority} • Retries: {selectedReminderForHistory.maxAttempts}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="grid h-8 w-8 place-items-center rounded-full text-neutral-400 hover:bg-zinc-100 hover:text-black transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="mt-6 space-y-3 max-h-96 overflow-y-auto pr-1">
              {!selectedReminderForHistory.attempts || selectedReminderForHistory.attempts.length === 0 ? (
                <p className="text-xs text-neutral-500 py-6 text-center">No call attempts recorded yet.</p>
              ) : (
                selectedReminderForHistory.attempts.map((attempt) => (
                  <div
                    key={attempt.id}
                    className="p-4 bg-zinc-50 rounded-[20px] text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-neutral-900">
                        📞 Attempt #{attempt.attemptNumber}
                      </span>
                      <span
                        className={`font-mono text-[10px] px-2 py-0.5 rounded-full ${
                          attempt.status === "COMPLETED" || attempt.status === "ANSWERED"
                            ? "bg-emerald-100 text-emerald-800"
                            : attempt.status === "NO_ANSWER" || attempt.status === "BUSY"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-neutral-200 text-neutral-700"
                        }`}
                      >
                        {attempt.status}
                      </span>
                    </div>

                    <div className="text-neutral-500 font-mono text-[11px] flex items-center justify-between pt-1">
                      <span>Time: {new Date(attempt.createdAt).toLocaleTimeString()}</span>
                      {attempt.duration !== undefined && attempt.duration !== null && (
                        <span>Duration: {attempt.duration}s</span>
                      )}
                    </div>

                    {attempt.transcript && (
                      <div className="mt-2 p-3 bg-white rounded-2xl border border-zinc-100 text-neutral-700 text-[11px]">
                        <span className="font-semibold text-neutral-900 block mb-1">Transcript:</span>
                        <p className="italic">{attempt.transcript}</p>
                      </div>
                    )}

                    {attempt.failureReason && (
                      <p className="text-rose-600 text-[11px]">
                        {/providerfault|sip-\d{3}|insufficient|trunk/i.test(attempt.failureReason)
                          ? "Our phone line couldn't place this call. It's on our side, not yours, and we've been alerted."
                          : /did-not-answer|no-answer|busy|voicemail/i.test(attempt.failureReason)
                          ? "You didn't pick up this call."
                          : `Reason: ${attempt.failureReason}`}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="pt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="rounded-full bg-neutral-100 hover:bg-neutral-200 px-5 py-2 text-xs font-medium text-neutral-800 transition cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}


      <PlanPickerModal
        open={showUpgradeModal}
        reason={planReason}
        onClose={() => {
          setShowUpgradeModal(false);
          setPlanReason(null);
        }}
      />
    </div>
  );
}
