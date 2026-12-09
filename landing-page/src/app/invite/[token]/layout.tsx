import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "A friend wants Remind to call you",
  description: "Your friend asked Remind's AI to give you a reminder call. Say yes or no.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
