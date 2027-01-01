"use client";

import ProtectedRoute from "@/components/ProtectedRoute";
import CubeLabLayout from "@/components/CubeLabLayout";
import {
  ProfileSection,
  PrivacySection,
  DataManagementSection,
  ThemeSection,
  NotificationSettings,
  AccountDeletionSection,
  KeyboardShortcutsSettings,
  OfflineAppSection,
} from "@/components/settings";
import { PageHeader } from "@/components/ui/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { OfflineFieldset, useIsOffline } from "@/components/offline/OfflineGate";

export default function SettingsPage() {
  const offline = useIsOffline();
  return (
    <ProtectedRoute>
      <CubeLabLayout activeSection="settings">
        <div className="container-responsive py-4 md:py-8">
          {offline && (
            <Alert tone="warning" title="You're offline" className="mb-4 md:mb-6">
              Account settings are unavailable until your connection is restored. Keyboard
              shortcuts and App &amp; offline settings remain available.
            </Alert>
          )}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-6">
            {/* Left Column */}
            <div className="space-y-4 md:space-y-6">
              <OfflineFieldset className="space-y-4 md:space-y-6">
                <ProfileSection />
                <PrivacySection />
                <NotificationSettings />
              </OfflineFieldset>
              <KeyboardShortcutsSettings />
            </div>

            {/* Right Column */}
            <div className="space-y-4 md:space-y-6">
              <OfflineFieldset>
                <ThemeSection />
              </OfflineFieldset>
              <OfflineAppSection />
              <OfflineFieldset className="space-y-4 md:space-y-6">
                <DataManagementSection />
                <AccountDeletionSection />
              </OfflineFieldset>
            </div>
          </div>
        </div>
      </CubeLabLayout>
    </ProtectedRoute>
  );
}
