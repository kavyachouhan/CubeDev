"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { Copy, Link2, MoreVertical, Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconButton } from "@/components/ui/IconButton";
import { Menu, type MenuItem } from "@/components/ui/Menu";
import { SkeletonList } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";
import { useConfirmDelete } from "@/components/ui/useConfirmDelete";
import { useToast } from "@/components/ui/Toast";
import { PLACEMENTS, PLACEMENT_LABELS, resolvePlacements } from "@/lib/feedback/types";
import { LifecycleBadge, MODE_LABELS, convexErrorMessage, formatDate } from "./shared";

/** All forms with lifecycle, where they appear, and quick actions. */
export function FormsList() {
  const router = useRouter();
  const forms = useQuery(api.feedbackForms.list);
  const setStatus = useMutation(api.feedbackForms.setStatus);
  const duplicate = useMutation(api.feedbackForms.duplicate);
  const remove = useMutation(api.feedbackForms.remove);
  const toast = useToast();

  const deletion = useConfirmDelete<{ id: Id<"feedbackForms">; name: string }>(async (target) => {
    try {
      await remove({ formId: target.id });
      toast.success("Form deleted");
    } catch (error) {
      toast.error(convexErrorMessage(error, "Couldn't delete the form"));
    }
  });

  const run = async (action: () => Promise<unknown>, success: string) => {
    try {
      await action();
      toast.success(success);
    } catch (error) {
      toast.error(convexErrorMessage(error));
    }
  };

  if (forms === undefined) return <SkeletonList rows={4} />;

  if (forms.length === 0) {
    return (
      <Card variant="static">
        <EmptyState
          title="No feedback forms yet"
          description="Create a form, choose where it appears, and switch it on."
          action={
            <ButtonLink href="/admin/feedback/forms/new" iconLeft={<Plus />}>
              New form
            </ButtonLink>
          }
        />
      </Card>
    );
  }

  return (
    <>
      <p className="type-caption">
        Only one form prompts at a time: the active form with the highest priority that matches the page.
      </p>
      <ul className="space-y-3">
        {forms.map((form) => {
          const live = form.status === "active";
          const editHref = `/admin/feedback/forms/${form._id}`;
          const placements = resolvePlacements(form.display);
          const linkPlaces =
            form.display.mode === "prompt" ? [] : PLACEMENTS.filter((p) => placements[p]).map((p) => PLACEMENT_LABELS[p].label);

          const items: MenuItem[] = [
            { label: "Edit", icon: <Pencil />, onSelect: () => router.push(editHref) },
            { label: "Duplicate as draft", icon: <Copy />, onSelect: () => run(() => duplicate({ formId: form._id }), "Draft copy created") },
            {
              label: "Copy editor link",
              icon: <Link2 />,
              onSelect: () =>
                navigator.clipboard
                  .writeText(`${window.location.origin}${editHref}`)
                  .then(() => toast.success("Link copied"))
                  .catch(() => toast.error("Couldn't copy the link")),
            },
            ...(form.responseCount === 0
              ? ([
                  { type: "separator" },
                  {
                    label: "Delete",
                    icon: <Trash2 />,
                    tone: "danger",
                    onSelect: () => deletion.request({ id: form._id, name: form.name }),
                  },
                ] as MenuItem[])
              : []),
          ];

          return (
            <Card as="li" key={form._id} variant="static" padding="md">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={editHref}
                      className="type-card-title truncate hover:text-(--primary) transition-colors max-w-full"
                    >
                      {form.name}
                    </Link>
                    <LifecycleBadge lifecycle={form.lifecycle} />
                  </div>
                  <p className="type-caption mt-1">
                    {form.responseCount} response{form.responseCount === 1 ? "" : "s"} · last {formatDate(form.lastResponseAt)} ·
                    priority {form.priority} · {form.fields.length} question{form.fields.length === 1 ? "" : "s"}
                    {form.schedule.endsAt ? ` · ends ${formatDate(form.schedule.endsAt)}` : ""}
                  </p>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    <Badge size="sm" tone="primary">
                      {MODE_LABELS[form.display.mode]}
                    </Badge>
                    {linkPlaces.map((label) => (
                      <Badge key={label} size="sm">
                        {label}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                  <ButtonLink href={editHref} size="sm" variant="secondary" iconLeft={<Pencil />} className="hidden sm:inline-flex">
                    Edit
                  </ButtonLink>
                  <Switch
                    checked={live}
                    aria-label={live ? `Deactivate ${form.name}` : `Activate ${form.name}`}
                    onChange={(on) =>
                      run(() => setStatus({ formId: form._id, status: on ? "active" : "inactive" }), on ? "Form activated" : "Form deactivated")
                    }
                  />
                  <Menu
                    title={form.name}
                    items={items}
                    trigger={(props) => (
                      <IconButton {...props} size="sm" aria-label={`More actions for ${form.name}`} icon={<MoreVertical />} />
                    )}
                  />
                </div>
              </div>
            </Card>
          );
        })}
      </ul>
      <ConfirmDeleteModal
        isOpen={deletion.isOpen}
        onClose={deletion.cancel}
        onConfirm={deletion.confirm}
        isDeleting={deletion.isDeleting}
        title="Delete form?"
        description="This form has no responses, so it can be deleted."
        itemName={deletion.target?.name}
        confirmLabel="Delete form"
      />
    </>
  );
}
