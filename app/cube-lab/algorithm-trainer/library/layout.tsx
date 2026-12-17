import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Library | Algorithm Trainer | CubeDev",
  description:
    "Browse beginner, intermediate and advanced algorithm sets for 3x3 and 2x2, and build your own.",
  robots: { index: false, follow: true },
  openGraph: {
    title: "Algorithm Library | CubeDev",
    description: "Beginner, intermediate and advanced algorithm sets, plus your own.",
    url: "https://cubedev.xyz/cube-lab/algorithm-trainer/library",
    siteName: "CubeDev",
    type: "website",
  },
};

export default function LibraryLayout({ children }: { children: React.ReactNode }) {
  return children;
}
