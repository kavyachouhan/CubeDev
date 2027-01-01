"use client";

import { useUser } from "@/components/UserProvider";
import { useRouter, usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { wcaSignInHref } from "@/lib/wca-config";
import { Button } from "@/components/ui/Button";
import { LoadingState } from "@/components/ui/Spinner";
import { useNetwork } from "@/components/offline/OfflineSyncProvider";
import { countAllPendingOps } from "@/lib/offline/idb";
import { plural } from "@/lib/offline/describe-sync";

interface ProtectedRouteProps {
  children: React.ReactNode;
  redirectTo?: string;
  loadingComponent?: React.ReactNode;
}

export default function ProtectedRoute({
  children,
  redirectTo,
  loadingComponent,
}: ProtectedRouteProps) {
  const { user, isLoading } = useUser();
  const router = useRouter();
  const pathname = usePathname();
  const offline = useNetwork() === "down";

  // After a session ends, say so if work on this device is waiting for it.
  const [unsynced, setUnsynced] = useState(0);
  const signedOut = !isLoading && !user;
  useEffect(() => {
    if (!signedOut) return;
    countAllPendingOps().then(setUnsynced, () => undefined);
  }, [signedOut]);

  const handleWCASignIn = () => {
    window.location.href = wcaSignInHref(pathname);
  };

  useEffect(() => {
    if (!isLoading && !user && redirectTo) {
      router.push(redirectTo);
    }
  }, [user, isLoading, router, redirectTo]);

  // Show loading state while checking authentication
  if (isLoading && !offline) {
    return (
      loadingComponent || (
        <div className="min-h-screen bg-(--background) flex items-center justify-center">
          <LoadingState label="Verifying authentication…" />
        </div>
      )
    );
  }

  // Show authentication required message if user is not authenticated
  if (!user) {
    return (
      <div className="min-h-screen bg-(--background) flex items-center justify-center p-4">
        <div className="max-w-md w-full mx-auto text-center space-y-6 bg-(--surface) border border-(--border) rounded-(--radius-card) p-8 shadow-xl">
          <div className="space-y-3">
            <h1 className="text-2xl md:text-3xl font-bold text-(--text-primary) font-statement">
              Authentication Required
            </h1>
            <p className="text-(--text-secondary) font-inter">
              Please sign in with your WCA account to access this page. You'll
              be redirected back here after signing in.
            </p>
            {unsynced > 0 && (
              <p className="type-body rounded-(--radius-control) border border-(--warning)/25 bg-(--warning)/10 px-3 py-2">
                {plural(unsynced, "change")} saved on this device{" "}
                {unsynced === 1 ? "hasn't" : "haven't"} synced yet.{" "}
                {unsynced === 1 ? "It syncs" : "They sync"} when you sign in to the same
                account.
              </p>
            )}
          </div>

          {offline && (
            <p role="status" className="type-body text-(--warning)!">
              You&apos;re offline. Signing in requires an internet connection.
            </p>
          )}

          <div className="space-y-3">
            <Button size="lg" fullWidth onClick={handleWCASignIn} disabled={offline}>
              Sign in with WCA
            </Button>

            <Button
              size="lg"
              fullWidth
              variant="secondary"
              disabled={offline}
              onClick={() => router.push("/")}
            >
              Go to home page
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Render the protected content if user is authenticated
  return <>{children}</>;
}