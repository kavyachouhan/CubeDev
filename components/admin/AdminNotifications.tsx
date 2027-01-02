"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Activity, Megaphone, Plus } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { Tabs } from "@/components/ui/Tabs";
import { BroadcastList } from "./notifications/BroadcastList";
import { DeliveryAnalytics } from "./notifications/DeliveryAnalytics";
import { NEW_BROADCAST_HREF } from "./notifications/shared";

type Tab = "broadcasts" | "delivery";

/** Admin notifications: announcements, and how every push is doing. */
export default function AdminNotifications() {
  const router = useRouter();
  const params = useSearchParams();
  const tab: Tab = params.get("tab") === "delivery" ? "delivery" : "broadcasts";

  return (
    <div className="min-h-full p-4 sm:p-6 lg:p-8 space-y-4 md:space-y-6">
      <PageHeader
        title="Notifications"
        hideTitleOnMobile
        description="Send announcements and track how notifications perform."
        stretchActionsOnMobile
        actions={
          <ButtonLink
            href={NEW_BROADCAST_HREF}
            iconLeft={<Plus className="w-4 h-4" />}
            className="w-full sm:w-auto"
          >
            New broadcast
          </ButtonLink>
        }
      />
      <Tabs<Tab>
        aria-label="Notification sections"
        value={tab}
        onChange={(next) =>
          router.replace(
            next === "delivery" ? "/admin/notifications?tab=delivery" : "/admin/notifications",
          )
        }
        items={[
          { value: "broadcasts", label: "Broadcasts", icon: <Megaphone /> },
          { value: "delivery", label: "Delivery", icon: <Activity /> },
        ]}
      />
      {tab === "broadcasts" ? <BroadcastList /> : <DeliveryAnalytics />}
    </div>
  );
}
