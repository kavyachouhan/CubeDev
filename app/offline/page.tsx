"use client";

/**
 * Shown by the service worker for any page that doesn't work offline, while
 * there's no connection. Same notice as every online-only page (OfflineGate),
 * so offline always looks and reads the same.
 */
import { useEffect } from "react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { OfflineNotice } from "@/components/offline/OfflineGate";
import { useNetwork } from "@/components/offline/OfflineSyncProvider";

export default function OfflinePage() {
  // The worker shows this page at the address the user asked for. Load the
  // real one as soon as the network is back.
  const network = useNetwork();
  useEffect(() => {
    if (network !== "up" || window.location.pathname === "/offline") return;
    const timer = window.setTimeout(() => window.location.reload(), 500);
    return () => window.clearTimeout(timer);
  }, [network]);

  return (
    <>
      <Header />
      <main className="flex-1">
        <div className="container-responsive py-8 md:py-12 max-w-4xl mx-auto">
          <OfflineNotice reason="This page needs the internet." />
        </div>
      </main>
      <Footer />
    </>
  );
}
