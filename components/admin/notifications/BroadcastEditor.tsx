"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAction, useMutation } from "convex/react";
import { BellRing, CalendarClock, Save, Send } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDeleteModal";
import { DateTimePicker } from "@/components/ui/DateTimePicker";
import { Field, Input, Textarea } from "@/components/ui/Field";
import { SelectMenu } from "@/components/ui/Menu";
import { PageHeader } from "@/components/ui/PageHeader";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useToast } from "@/components/ui/Toast";
import {
  validateContent,
  validateScheduledAt,
  type BroadcastErrors,
} from "@/lib/notifications/broadcast-validation";
import { notificationErrorMessage } from "@/lib/notifications/error-message";
import {
  AUDIENCE_GROUPS,
  AUDIENCE_LABELS,
  BODY_MAX,
  TITLE_MAX,
  type AudienceGroup,
} from "@/lib/notifications/types";
import { formatDateTime } from "../feedback/shared";
import { BroadcastPreview } from "./BroadcastPreview";
import { PeoplePicker } from "./PeoplePicker";
import {
  broadcastHref,
  StatusBadge,
  TEMPLATES,
  type Audience,
  type Broadcast,
  type Person,
} from "./shared";

type Busy = "save" | "test" | "review" | null;
type Reach = "everyone" | "group" | "people";
type Group = Exclude<AudienceGroup, "everyone">;

const GROUPS = AUDIENCE_GROUPS.filter((kind): kind is Group => kind !== "everyone");

interface Draft {
  title: string;
  body: string;
  url: string;
  reach: Reach;
  /** Kept while another reach is chosen, so switching back loses nothing. */
  group: Group;
  people: Person[];
}

interface Estimate {
  recipients: number;
  push: number;
  complete: boolean;
}

function toDraft(broadcast: Broadcast | null, requested: string | null): Draft {
  const kind = broadcast?.audience.kind ?? requested;
  const group = GROUPS.find((g) => g === kind);
  return {
    title: broadcast?.title ?? "",
    body: broadcast?.body ?? "",
    url: broadcast?.url ?? "",
    reach: group ? "group" : kind === "people" ? "people" : "everyone",
    group: group ?? GROUPS[0],
    people: broadcast?.people ?? [],
  };
}

function toAudience({ reach, group, people }: Draft): Audience {
  if (reach === "people") return { kind: "people", userIds: people.map((p) => p.id) };
  return { kind: reach === "group" ? group : "everyone" };
}

/** Writes a broadcast, previews it, and sends or schedules it after a confirmation. */
export function BroadcastEditor({ broadcast }: { broadcast: Broadcast | null }) {
  const router = useRouter();
  const requestedAudience = useSearchParams().get("audience");
  const toast = useToast();
  const create = useMutation(api.adminBroadcasts.create);
  const update = useMutation(api.adminBroadcasts.update);
  const publish = useMutation(api.adminBroadcasts.publish);
  const sendTest = useMutation(api.adminBroadcasts.sendTest);
  const estimateAudience = useAction(api.adminBroadcasts.estimateAudience);

  const [draft, setDraft] = useState<Draft>(() => toDraft(broadcast, requestedAudience));
  const [when, setWhen] = useState<"now" | "later">("now");
  const [scheduledAt, setScheduledAt] = useState<number | null>(null);
  const [errors, setErrors] = useState<BroadcastErrors & { people?: string }>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  // One id for this form, so a create that is repeated can't make two drafts.
  const requestId = useRef<string>(undefined);
  const draftId = useRef(broadcast?._id ?? null);
  const formRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const change = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setErrors({});
    setDirty(true);
  };

  /** Shows errors next to their fields and moves to the first. True when there are none. */
  const show = (found: typeof errors) => {
    setErrors(found);
    if (Object.keys(found).length === 0) return true;
    requestAnimationFrame(() =>
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
    );
    return false;
  };

  const isValid = (publishing: boolean) => {
    const found: typeof errors = validateContent(draft);
    if (draft.reach === "people" && draft.people.length === 0) {
      found.people = "Choose at least one person";
    }
    if (publishing && when === "later") {
      const error = validateScheduledAt(scheduledAt ?? Number.NaN, Date.now());
      if (error) found.scheduledAt = error;
    }
    return show(found);
  };

  const run = async (task: Exclude<Busy, null>, fallback: string, action: () => Promise<void>) => {
    setBusy(task);
    try {
      await action();
    } catch (error) {
      toast.error(notificationErrorMessage(error, fallback));
    } finally {
      setBusy(null);
    }
  };

  /** Saves the draft and returns its id. */
  const persist = async () => {
    const content = {
      title: draft.title,
      body: draft.body,
      url: draft.url || undefined,
      audience: toAudience(draft),
    };
    if (draftId.current) {
      await update({ broadcastId: draftId.current, ...content });
    } else {
      requestId.current ??= crypto.randomUUID();
      draftId.current = await create({ ...content, requestId: requestId.current });
    }
    setDirty(false);
    return draftId.current;
  };

  const save = () => {
    if (!isValid(false)) return;
    void run("save", "Couldn't save the draft", async () => {
      const id = await persist();
      toast.success("Draft saved");
      if (!broadcast) router.replace(broadcastHref(id));
    });
  };

  const test = () => {
    if (!show(validateContent(draft))) return;
    void run("test", "Couldn't send the test", async () => {
      await sendTest({ title: draft.title, body: draft.body, url: draft.url || undefined });
      toast.success("Test sent to your devices");
    });
  };

  const review = () => {
    if (!isValid(true)) return;
    void run("review", "Couldn't count the recipients", async () => {
      const counted = await estimateAudience({ audience: toAudience(draft) });
      if (counted.recipients === 0) toast.warning("Nobody is in this audience right now.");
      else setEstimate(counted);
    });
  };

  const confirm = async () => {
    try {
      const broadcastId = await persist();
      await publish({
        broadcastId,
        scheduledAt: when === "later" ? (scheduledAt ?? undefined) : undefined,
      });
      toast.success(when === "later" ? "Broadcast scheduled" : "Broadcast sent");
      router.replace(broadcastHref(broadcastId));
    } catch (error) {
      toast.error(notificationErrorMessage(error, "Couldn't publish the broadcast"));
    } finally {
      setEstimate(null);
    }
  };

  const people = (n: number) => `${n.toLocaleString()} ${n === 1 ? "person" : "people"}`;
  const later = when === "later";

  const actions = (size: "sm" | "md") => (
    <>
      <Button
        size={size}
        variant="secondary"
        iconLeft={<Save className="w-4 h-4" />}
        onClick={save}
        loading={busy === "save"}
        loadingText="Saving…"
        disabled={busy !== null || !dirty}
      >
        Save draft
      </Button>
      <Button
        size={size}
        iconLeft={later ? <CalendarClock className="w-4 h-4" /> : <Send className="w-4 h-4" />}
        onClick={review}
        loading={busy === "review"}
        loadingText="Checking…"
        disabled={busy !== null}
      >
        {later ? "Schedule" : "Send"}
      </Button>
    </>
  );

  return (
    <div className="min-h-full flex flex-col p-4 sm:p-6 lg:p-8 space-y-4 md:space-y-6">
      <PageHeader
        back={{ href: "/admin/notifications", label: "All broadcasts" }}
        title={broadcast ? "Edit broadcast" : "New broadcast"}
        eyebrow={broadcast ? <StatusBadge status={broadcast.status} /> : undefined}
        actions={<div className="hidden sm:flex items-center gap-2">{actions("md")}</div>}
      />

      <div className="grid gap-4 md:gap-6 xl:grid-cols-[minmax(0,1fr)_24rem] items-start">
        <div ref={formRef} className="space-y-4 md:space-y-6 min-w-0">
          <Card variant="static">
            <CardHeader as="h2" title="Message" />
            <div className="space-y-4">
              <div>
                <span className="type-label block mb-1.5">Templates</span>
                <div className="flex flex-wrap gap-2">
                  {TEMPLATES.map(({ name, ...content }) => (
                    <Button
                      key={name}
                      size="sm"
                      variant="secondary"
                      onClick={() => change(content)}
                    >
                      {name}
                    </Button>
                  ))}
                </div>
              </div>
              <Field label="Title" required error={errors.title}>
                <Input
                  value={draft.title}
                  maxLength={TITLE_MAX}
                  invalid={!!errors.title}
                  onChange={(e) => change({ title: e.target.value })}
                />
              </Field>
              <Field label="Message" required error={errors.body}>
                <Textarea
                  rows={3}
                  value={draft.body}
                  maxLength={BODY_MAX}
                  invalid={!!errors.body}
                  onChange={(e) => change({ body: e.target.value })}
                />
              </Field>
              <Field label="Link" error={errors.url}>
                <Input
                  value={draft.url}
                  className="font-mono"
                  placeholder="/cube-lab/timer"
                  invalid={!!errors.url}
                  onChange={(e) => change({ url: e.target.value })}
                />
              </Field>
            </div>
          </Card>

          <Card variant="static">
            <CardHeader as="h2" title="Audience" />
            <div className="space-y-4">
              <SegmentedControl<Reach>
                aria-label="Audience"
                fullWidth="mobile"
                value={draft.reach}
                onChange={(reach) => change({ reach })}
                options={[
                  { value: "everyone", label: "Everyone" },
                  { value: "group", label: "Group" },
                  { value: "people", label: "People" },
                ]}
              />
              {draft.reach === "group" && (
                <Field label="Group">
                  <SelectMenu<Group>
                    label="Group"
                    value={draft.group}
                    onChange={(group) => change({ group })}
                    options={GROUPS.map((kind) => ({ value: kind, ...AUDIENCE_LABELS[kind] }))}
                  />
                </Field>
              )}
              {draft.reach === "people" && (
                <PeoplePicker
                  selected={draft.people}
                  error={errors.people}
                  onChange={(selected) => change({ people: selected })}
                />
              )}
            </div>
          </Card>

          <Card variant="static">
            <CardHeader as="h2" title="Delivery" />
            <div className="space-y-4">
              <SegmentedControl<"now" | "later">
                aria-label="Delivery"
                fullWidth="mobile"
                value={when}
                onChange={setWhen}
                options={[
                  { value: "now", label: "Send now" },
                  { value: "later", label: "Schedule" },
                ]}
              />
              {later && (
                <Field label="Date and time" required error={errors.scheduledAt}>
                  <DateTimePicker
                    mode="datetime"
                    fullWidth
                    min={Date.now()}
                    value={scheduledAt}
                    onChange={(value) => {
                      setScheduledAt(value);
                      setErrors({});
                    }}
                  />
                </Field>
              )}
            </div>
          </Card>
        </div>

        <aside className="xl:sticky xl:top-4 min-w-0">
          <Card variant="static">
            <CardHeader as="h2" title="Preview" />
            <div className="space-y-4">
              <BroadcastPreview title={draft.title} body={draft.body} />
              <Button
                fullWidth
                variant="secondary"
                iconLeft={<BellRing className="w-4 h-4" />}
                onClick={test}
                loading={busy === "test"}
                loadingText="Sending…"
                disabled={busy !== null}
              >
                Send me a test
              </Button>
            </div>
          </Card>
        </aside>
      </div>

      {/* Mobile action bar, as in the feedback form editor */}
      <div className="sm:hidden mt-auto sticky bottom-0 z-(--z-sticky) -mx-4 -mb-4 px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] bg-(--surface) border-t border-(--border)">
        <div className="grid grid-cols-2 gap-2">{actions("sm")}</div>
      </div>

      <ConfirmDialog
        isOpen={estimate !== null}
        onClose={() => setEstimate(null)}
        onConfirm={confirm}
        tone="primary"
        title={later ? "Schedule broadcast?" : "Send broadcast?"}
        description={
          estimate && (
            <>
              {estimate.complete ? "" : "At least "}
              {people(estimate.recipients)} will receive this
              {later && scheduledAt ? ` on ${formatDateTime(scheduledAt)}` : ""}.{" "}
              {estimate.push.toLocaleString()} with push notifications on.
            </>
          )
        }
        itemName={draft.title}
        confirmLabel={later ? "Schedule" : "Send now"}
        confirmingLabel={later ? "Scheduling…" : "Sending…"}
      />
    </div>
  );
}
