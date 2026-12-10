"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { BarChart3, ListChecks, Plus } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { Tabs } from "@/components/ui/Tabs";
import { FeedbackAnalytics } from "./feedback/FeedbackAnalytics";
import { FormsList } from "./feedback/FormsList";

type Tab = "analytics" | "forms";

/** Admin feedback: response analytics and configurable forms. */
export default function AdminFeedback() {
  const router = useRouter();
  const params = useSearchParams();
  const tab: Tab = params.get("tab") === "forms" ? "forms" : "analytics";

  return (
    <div className="min-h-full p-4 sm:p-6 lg:p-8 space-y-6">
      <PageHeader
        className="mb-0! md:mb-0!"
        title="Feedback"
        hideTitleOnMobile
        description="Build forms, control where and when they appear, and review what people say."
        stretchActionsOnMobile
        actions={
          <ButtonLink href="/admin/feedback/forms/new" iconLeft={<Plus />} className="w-full sm:w-auto">
            New form
          </ButtonLink>
        }
      />
      <Tabs<Tab>
        aria-label="Feedback sections"
        value={tab}
        onChange={(next) => router.replace(next === "forms" ? "/admin/feedback?tab=forms" : "/admin/feedback")}
        items={[
          { value: "analytics", label: "Responses", icon: <BarChart3 /> },
          { value: "forms", label: "Forms", icon: <ListChecks /> },
        ]}
      />
      {tab === "analytics" ? <FeedbackAnalytics /> : <FormsList />}
    </div>
  );
}
