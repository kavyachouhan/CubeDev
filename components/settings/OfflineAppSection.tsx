"use client";

/**
 * Settings → App & offline: install CubeDev as an app, and see what is kept
 * on this device for offline use.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Download, HardDrive, MonitorSmartphone, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { SettingRow } from "@/components/ui/SettingRow";
import { useToast } from "@/components/ui/Toast";
import { useOfflineSync } from "@/components/offline/OfflineSyncProvider";
import {
  isDesktopFirefox,
  isIosSafari,
  isStandalone,
  promptInstall,
  useInstallPrompt,
} from "@/lib/pwa/install";

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface StorageInfo {
  usage: number;
  persisted: boolean;
}

export default function OfflineAppSection() {
  const toast = useToast();
  const { canPrompt, installed } = useInstallPrompt();
  const { state } = useOfflineSync();
  const [standalone, setStandalone] = useState(false);
  const [ios, setIos] = useState(false);
  const [desktopFirefox, setDesktopFirefox] = useState(false);
  const [storage, setStorage] = useState<StorageInfo | null>(null);

  useEffect(() => {
    setStandalone(isStandalone());
    setIos(isIosSafari());
    setDesktopFirefox(isDesktopFirefox());
    void (async () => {
      if (!navigator.storage?.estimate) return;
      const [estimate, persisted] = await Promise.all([
        navigator.storage.estimate(),
        navigator.storage.persisted?.() ?? Promise.resolve(false),
      ]);
      setStorage({ usage: estimate.usage ?? 0, persisted });
    })();
  }, []);

  const protectData = async () => {
    const granted = (await navigator.storage?.persist?.()) ?? false;
    setStorage((s) => (s ? { ...s, persisted: granted } : s));
    if (granted) toast.success("Offline data is now protected");
    else
      toast.info("Your browser declined the request", {
        description: "Installing CubeDev as an app makes approval more likely.",
      });
  };

  const install = async () => {
    const accepted = await promptInstall();
    if (accepted) toast.success("CubeDev installed");
  };

  let installRow: { description: string; control?: ReactNode };
  if (standalone || installed) {
    installRow = {
      description: "CubeDev is installed on this device and opens without an internet connection.",
      control: (
        <Badge tone="success" size="md">
          Installed
        </Badge>
      ),
    };
  } else if (canPrompt) {
    installRow = {
      description:
        "Open CubeDev from your home screen or desktop, with or without an internet connection.",
      control: (
        <Button size="sm" iconLeft={<Download />} onClick={() => void install()}>
          Install
        </Button>
      ),
    };
  } else if (ios) {
    installRow = {
      description:
        "In Safari, open the Share menu and select Add to Home Screen. Installing also prevents iOS from automatically removing your offline data.",
    };
  } else if (desktopFirefox) {
    installRow = {
      description:
        "This browser does not support app installation. Offline access remains available in a browser tab. To install the app, use Google Chrome or Microsoft Edge.",
    };
  } else {
    installRow = {
      description: "Open your browser menu and select Install or Add to Home Screen.",
    };
  }

  const unsynced = state.summary.pending + state.summary.failed;

  return (
    <Card variant="static">
      <CardHeader
        title="App & offline"
        description="Install CubeDev and manage the data stored on this device"
      />
      <div className="space-y-3">
        <SettingRow
          variant="card"
          icon={<MonitorSmartphone />}
          label="Install app"
          description={installRow.description}
          control={installRow.control}
        />
        <SettingRow
          variant="card"
          icon={<RefreshCw />}
          label="Sync status"
          description={
            unsynced > 0
              ? "Some changes are stored only on this device. They sync automatically when you are online."
              : "All changes on this device are saved to your account."
          }
          control={
            <Badge tone={unsynced > 0 ? "warning" : "success"} size="md">
              {unsynced > 0 ? `${unsynced} pending` : "Up to date"}
            </Badge>
          }
        />
        {storage && (
          <SettingRow
            variant="card"
            icon={<HardDrive />}
            label="Offline storage"
            description={`${formatBytes(storage.usage)} used. ${
              storage.persisted
                ? "Your browser will not remove this data automatically."
                : "Your browser may remove this data when storage is low."
            }`}
            control={
              storage.persisted ? (
                <Badge tone="success" size="md">
                  Protected
                </Badge>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => void protectData()}>
                  Protect
                </Button>
              )
            }
          />
        )}
      </div>
    </Card>
  );
}
