import type { Metadata, Viewport } from "next";
import { Anton, Inter, JetBrains_Mono, Oswald } from "next/font/google";
import "./globals.css";
import { ConvexClientProvider } from "@/components/ConvexClientProvider";
import { UserProvider } from "@/components/UserProvider";
import { ThemeProviderWrapper } from "@/components/ThemeProviderWrapper";
import { FeedbackProvider } from "@/components/feedback";
import { ToastProvider } from "@/components/ui/Toast";
import { OfflineSyncProvider } from "@/components/offline/OfflineSyncProvider";
import { NotificationClickTracker } from "@/components/notifications/NotificationClickTracker";
import { ServiceWorkerManager } from "@/components/pwa/ServiceWorkerManager";
import { Analytics } from "@vercel/analytics/next";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const anton = Anton({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-anton",
  display: "swap",
});

const oswald = Oswald({
  subsets: ["latin"],
  variable: "--font-oswald",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: "CubeDev - Professional Speedcubing Tools",
  description:
    "Professional timing, advanced analytics, personalized coaching, and training tools designed for cubers who want to push their limits. Set goals, track progress, and master speedcubing with CubeDev.",
  keywords: [
    "speedcubing",
    "rubiks cube",
    "timer",
    "cubing",
    "speedsolving",
    "WCA",
    "puzzle",
    "speedcubing coach",
    "cubing goals",
    "training plans",
    "speedcubing training",
    "cubing analytics",
  ],
  applicationName: "CubeDev",
  appleWebApp: {
    capable: true,
    title: "CubeDev",
    statusBarStyle: "black-translucent",
  },
  icons: {
    apple: "/icons/apple-touch-icon.png",
  },
  authors: [{ name: "CubeDev Team" }],
  creator: "CubeDev",
  publisher: "CubeDev",
  robots: "index, follow",
  openGraph: {
    title: "CubeDev - Professional Speedcubing Tools",
    description:
      "Master your speedcubing with professional timing and analytics tools",
    url: "https://cubedev.xyz",
    siteName: "CubeDev",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "CubeDev - Professional Speedcubing Tools",
    description:
      "Master your speedcubing with professional timing, analytics tools, and personalized coaching. Set goals and track your progress.",
  },
};

export const viewport: Viewport = {
  // Browser and installed-app chrome: the theme's page background.
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0f" },
    { media: "(prefers-color-scheme: light)", color: "#f0f7ff" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Prevent theme flash by applying theme before React hydration */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var root = document.documentElement;
                  var stored = localStorage.getItem('cubedev-theme-preferences');
                  var prefs = stored ? JSON.parse(stored) : {};
                  var themeMode = prefs.themeMode || 'dark';

                  var effectiveTheme = themeMode;
                  if (themeMode === 'auto') {
                    effectiveTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
                  }

                  root.setAttribute('data-theme', effectiveTheme);
                  root.setAttribute('data-color-scheme', prefs.colorScheme || 'blue');
                  root.setAttribute('data-timer-size', prefs.timerFontSize || 'lg');
                  root.setAttribute('data-timer-font', prefs.timerFontFamily || 'mono');
                  root.setAttribute('data-timer-layout', prefs.timerLayout || 'compact');
                  if (prefs.reduceMotion) root.setAttribute('data-reduce-motion', 'true');
                  if (prefs.disableGlow) root.setAttribute('data-disable-glow', 'true');
                  if (prefs.highContrast) root.setAttribute('data-high-contrast', 'true');
                } catch (e) {
                  document.documentElement.setAttribute('data-theme', 'dark');
                  document.documentElement.setAttribute('data-color-scheme', 'blue');
                  document.documentElement.setAttribute('data-timer-layout', 'compact');
                }
              })();
            `,
          }}
        />
      </head>
      <body
        className={`${inter.variable} ${anton.variable} ${oswald.variable} ${jetbrainsMono.variable} antialiased min-h-screen flex flex-col overflow-x-hidden`}
      >
        <ConvexClientProvider>
          <UserProvider>
            <ThemeProviderWrapper>
              <ToastProvider>
                <OfflineSyncProvider>
                  <ServiceWorkerManager />
                  <NotificationClickTracker />
                  <FeedbackProvider>
                    {children}
                  </FeedbackProvider>
                </OfflineSyncProvider>
              </ToastProvider>
              <Analytics />
            </ThemeProviderWrapper>
          </UserProvider>
        </ConvexClientProvider>
      </body>
    </html>
  );
}