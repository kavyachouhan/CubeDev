import type { MetadataRoute } from "next";

/**
 * Web App Manifest (served at /manifest.webmanifest): what makes CubeDev
 * installable. Colors match the dark theme's background and the icons in
 * public/icons (scripts/generate-pwa-icons.mjs).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "CubeDev",
    short_name: "CubeDev",
    description:
      "Speedcubing timer, statistics and algorithm trainer. Practice offline; your solves sync when you reconnect.",
    start_url: "/cube-lab/timer?source=pwa",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0a0a0f",
    theme_color: "#0a0a0f",
    categories: ["sports", "utilities", "education"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Timer",
        url: "/cube-lab/timer?source=pwa-shortcut",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
      },
      {
        name: "Statistics",
        url: "/cube-lab/statistics?source=pwa-shortcut",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
      },
      {
        name: "Practice algorithms",
        url: "/cube-lab/algorithm-trainer/practice?source=pwa-shortcut",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
      },
    ],
  };
}
