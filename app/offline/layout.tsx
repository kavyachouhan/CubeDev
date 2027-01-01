import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Offline - CubeDev",
  description: "You're offline. The timer and statistics still work.",
  robots: { index: false, follow: false },
};

export default function OfflineLayout({ children }: { children: React.ReactNode }) {
  return children;
}
