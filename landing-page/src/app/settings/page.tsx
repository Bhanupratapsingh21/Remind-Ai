"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useAppSelector } from "@/store";
import { SiteNav } from "@/components/site/SiteNav";
import { SettingsPanel } from "@/components/SettingsPanel";

export default function SettingsPage() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading } = useAppSelector((state) => state.auth);

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) router.push("/login");
    else if (!user?.isOnboarded) router.push("/onboarding");
  }, [isAuthenticated, isLoading, user, router]);

  if (!isAuthenticated || !user?.isOnboarded) return null;

  return (
    <div className="min-h-screen bg-canvas text-ink antialiased">
      <SiteNav
        showLinks={false}
        right={
          <Link
            href="/dashboard"
            className="flex items-center gap-1.5 rounded-xl border border-zinc-300 px-3 py-2 text-xs font-medium text-zinc-900 transition hover:bg-zinc-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Dashboard
          </Link>
        }
      />
      <main className="mx-auto max-w-2xl px-4 pb-16 pt-6 sm:px-6">
        <h1 className="font-display text-3xl tracking-[-0.03em] text-zinc-950 sm:text-4xl">Settings</h1>
        <p className="mt-1 text-sm text-zinc-500">Your number, calling hours, and who calls you.</p>
        <div className="mt-6 rounded-[28px] bg-white p-6 sm:p-8">
          <SettingsPanel onDone={() => router.push("/dashboard")} />
        </div>
      </main>
    </div>
  );
}
