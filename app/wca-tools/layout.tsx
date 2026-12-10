import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "WCA Tools | CubeDev",
  description:
    "Free speedcubing competition tools: average and target calculator, Kinch rank, sum of ranks, competitor comparison, WCA birthday and record streaks. No account needed.",
  openGraph: {
    title: "WCA Tools | CubeDev",
    description:
      "Free speedcubing competition tools built on official WCA data. No account needed.",
    type: "website",
  },
};

export default function WcaToolsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
