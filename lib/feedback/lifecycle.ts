import type { FormLifecycle, FormSchedule, FormStatus } from "./types";

/**
 * Where a form is in its life, combining the admin's status with its
 * schedule. Only "active" forms are served to users.
 */
export function getFormLifecycle(
  form: { status: FormStatus; schedule: FormSchedule },
  now: number,
): FormLifecycle {
  if (form.status === "draft") return "draft";
  if (form.status === "inactive") return "inactive";
  const { startsAt, endsAt } = form.schedule;
  if (endsAt !== undefined && now >= endsAt) return "expired";
  if (startsAt !== undefined && now < startsAt) return "scheduled";
  return "active";
}

export const LIFECYCLE_LABELS: Record<FormLifecycle, string> = {
  draft: "Draft",
  scheduled: "Scheduled",
  active: "Active",
  expired: "Expired",
  inactive: "Inactive",
};
