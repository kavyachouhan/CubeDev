"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { CalendarClock, Eye, Info, ListChecks, MonitorSmartphone, Plus, Save, Settings2, Target, X } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { DateTimePicker } from "@/components/ui/DateTimePicker";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Textarea } from "@/components/ui/Field";
import { IconButton } from "@/components/ui/IconButton";
import { Modal } from "@/components/ui/Modal";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { OptionTiles } from "@/components/ui/OptionTiles";
import { PageHeader } from "@/components/ui/PageHeader";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { SkeletonCard } from "@/components/ui/Skeleton";
import { SwitchRow } from "@/components/ui/Switch";
import { Tabs, tabPanelProps } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { FeedbackForm } from "@/components/feedback/FeedbackForm";
import { GLOBAL_PROMPT_GAP_DAYS } from "@/lib/feedback/eligibility";
import { ALWAYS_EXCLUDED_ROUTES, DEFAULT_FOCUS_EXCLUDES, isRouteTargeted } from "@/lib/feedback/routes";
import { validateFormConfig, type ValidationErrors } from "@/lib/feedback/validation";
import {
  DEFAULT_DISPLAY,
  DEFAULT_ENTRY_LABEL,
  DEFAULT_TARGETING,
  ENTRY_LABEL_MAX,
  MAX_FIELDS,
  PLACEMENTS,
  PLACEMENT_LABELS,
  resolvePlacements,
  type Audience,
  type FeedbackField,
  type FeedbackFormConfig,
  type FormDisplay,
  type FormStatus,
} from "@/lib/feedback/types";
import { QuestionList } from "./QuestionList";
import { QuestionModal } from "./QuestionModal";
import { LifecycleBadge, MODE_LABELS, convexErrorMessage } from "./shared";

type Section = "general" | "questions" | "audience" | "display";
const TABS_ID = "feedback-form-editor";

const BLANK_FORM: FeedbackFormConfig = {
  slug: "",
  name: "",
  title: "",
  description: "",
  successMessage: "Thanks for your feedback!",
  status: "draft",
  priority: 10,
  fields: [{ id: "comments", type: "long_text", label: "What could we do better?", required: true }],
  targeting: { ...DEFAULT_TARGETING, excludeRoutes: [...DEFAULT_FOCUS_EXCLUDES] },
  schedule: {},
  display: DEFAULT_DISPLAY,
};

/** Which tab each validation error key belongs to. */
function sectionOf(key: string): Section {
  if (key.startsWith("fields")) return "questions";
  if (key.startsWith("targeting") || key.startsWith("schedule")) return "audience";
  if (key.startsWith("display")) return "display";
  return "general";
}

function toConfig(form: FeedbackFormConfig): FeedbackFormConfig {
  return {
    slug: form.slug,
    name: form.name,
    title: form.title,
    description: form.description ?? "",
    successMessage: form.successMessage,
    status: form.status,
    priority: form.priority,
    fields: form.fields,
    targeting: form.targeting,
    schedule: form.schedule,
    display: { ...form.display, placements: resolvePlacements(form.display) },
  };
}

function nextFieldId(fields: FeedbackField[]) {
  const ids = new Set(fields.map((f) => f.id));
  let n = fields.length + 1;
  while (ids.has(`q${n}`)) n++;
  return `q${n}`;
}

/** Label + stepper + optional hint, laid out like a Field. */
function StepperField({
  label,
  hint,
  error,
  ...stepper
}: {
  label: string;
  hint?: string;
  error?: string;
  value: number;
  onChange: (n: number) => void;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
}) {
  return (
    <div className="min-w-0">
      <span className="type-label block mb-1.5">{label}</span>
      <NumberStepper aria-label={label} {...stepper} />
      {error ? (
        <p role="alert" className="text-xs text-(--error) font-inter mt-1.5">
          {error}
        </p>
      ) : (
        hint && <p className="type-caption mt-1.5">{hint}</p>
      )}
    </div>
  );
}

function RouteListEditor({
  label,
  hint,
  routes,
  onChange,
  error,
}: {
  label: string;
  hint: string;
  routes: string[];
  onChange: (routes: string[]) => void;
  error?: string;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const value = draft.trim();
    if (!value || routes.includes(value)) return;
    onChange([...routes, value]);
    setDraft("");
  };
  return (
    <div className="space-y-2">
      <Field label={label} hint={hint} error={error}>
        <Input
          value={draft}
          placeholder="/cube-lab/*"
          className="font-mono"
          invalid={!!error}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          trailing={
            <Button size="sm" variant="ghost" onClick={add} disabled={!draft.trim()}>
              Add
            </Button>
          }
        />
      </Field>
      {routes.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={`${label} routes`}>
          {routes.map((route) => (
            <li
              key={route}
              className="inline-flex items-center gap-1 max-w-full pl-2.5 pr-0.5 rounded-(--radius-badge) bg-(--surface-elevated) border border-(--border) text-xs font-mono text-(--text-secondary)"
            >
              <span className="truncate">{route}</span>
              <IconButton size="sm" aria-label={`Remove ${route}`} icon={<X />} onClick={() => onChange(routes.filter((r) => r !== route))} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function FormEditor({ formId }: { formId: Id<"feedbackForms"> | null }) {
  const router = useRouter();
  const toast = useToast();
  const existing = useQuery(api.feedbackForms.get, formId ? { formId } : "skip");
  const create = useMutation(api.feedbackForms.create);
  const update = useMutation(api.feedbackForms.update);

  const [config, setConfig] = useState<FeedbackFormConfig | null>(formId ? null : BLANK_FORM);
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [section, setSection] = useState<Section>("general");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [testPath, setTestPath] = useState("/");
  const [editing, setEditing] = useState<{ index: number | null; field: FeedbackField } | null>(null);

  // Initialise once from the stored form; later live updates don't clobber edits.
  useEffect(() => {
    if (existing && !config) setConfig(toConfig(existing));
  }, [existing, config]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  if (formId && existing === null) {
    return (
      <div className="min-h-full p-4 sm:p-6 lg:p-8">
        <Card variant="static">
          <EmptyState title="Form not found" description="It may have been deleted." />
        </Card>
      </div>
    );
  }
  if (!config) {
    return (
      <div className="min-h-full p-4 sm:p-6 lg:p-8 space-y-4">
        <SkeletonCard lines={2} />
        <SkeletonCard lines={8} />
      </div>
    );
  }

  const change = (patch: Partial<FeedbackFormConfig>) => {
    setConfig((c) => (c ? { ...c, ...patch } : c));
    setDirty(true);
  };
  const changeDisplay = (patch: Partial<FormDisplay>) => change({ display: { ...config.display, ...patch } });
  const placements = resolvePlacements(config.display);
  const hasResponses = (existing?.responseCount ?? 0) > 0;
  const pathMatches = isRouteTargeted(config.targeting, testPath || "/");

  const errorSections = new Set(Object.keys(errors).map(sectionOf));
  const tabBadge = (s: Section) =>
    errorSections.has(s) ? <span className="w-2 h-2 rounded-full bg-(--error)" aria-label="has errors" /> : undefined;

  const save = async () => {
    const found = validateFormConfig(config);
    setErrors(found);
    const keys = Object.keys(found);
    if (keys.length > 0) {
      setSection(sectionOf(keys[0]));
      toast.error("Some settings need attention.");
      return;
    }
    setSaving(true);
    try {
      if (formId) {
        const result = await update({ formId, config });
        toast.success(`Saved (version ${result.version})`);
        setDirty(false);
      } else {
        const id = await create({ config });
        toast.success("Form created");
        setDirty(false);
        router.replace(`/admin/feedback/forms/${id}`);
      }
    } catch (error) {
      toast.error(convexErrorMessage(error, "Couldn't save the form"));
    } finally {
      setSaving(false);
    }
  };

  const saveQuestion = (field: FeedbackField) => {
    if (!editing) return;
    const fields =
      editing.index === null ? [...config.fields, field] : config.fields.map((f, i) => (i === editing.index ? field : f));
    change({ fields });
    setEditing(null);
    // Clear stale per-question errors; the next save re-validates everything.
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith("fields"))));
  };

  const moveField = (index: number, dir: -1 | 1) => {
    const fields = [...config.fields];
    [fields[index], fields[index + dir]] = [fields[index + dir], fields[index]];
    change({ fields });
  };

  const preview = (
    <FeedbackForm
      key={JSON.stringify(config.fields)}
      id="feedback-preview"
      fields={config.fields}
      description={config.description}
      onSubmit={() => {
        toast.info("Preview only: nothing was submitted.");
      }}
    />
  );

  const actions = (size: "sm" | "md") => (
    <>
      <Button size={size} variant="secondary" className="xl:hidden" iconLeft={<Eye />} onClick={() => setPreviewOpen(true)}>
        Preview
      </Button>
      <Button size={size} iconLeft={<Save />} loading={saving} loadingText="Saving…" onClick={save} disabled={!dirty && !!formId}>
        {formId ? "Save changes" : "Create form"}
      </Button>
    </>
  );

  return (
    <div className="min-h-full flex flex-col p-4 sm:p-6 lg:p-8 space-y-6">
      <PageHeader
        className="mb-0! md:mb-0!"
        back={{ href: "/admin/feedback?tab=forms", label: "All forms" }}
        title={formId ? config.name || "Edit form" : "New feedback form"}
        eyebrow={existing ? <LifecycleBadge lifecycle={existing.lifecycle} /> : undefined}
        actions={<div className="hidden sm:flex items-center gap-2">{actions("md")}</div>}
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem] items-start">
        <div className="space-y-4 min-w-0">
          <Tabs<Section>
            id={TABS_ID}
            aria-label="Form settings"
            value={section}
            onChange={setSection}
            items={[
              { value: "general", label: "General", icon: <Settings2 />, badge: tabBadge("general") },
              { value: "questions", label: `Questions (${config.fields.length})`, icon: <ListChecks />, badge: tabBadge("questions") },
              { value: "audience", label: "Audience & schedule", icon: <Target />, badge: tabBadge("audience") },
              { value: "display", label: "Display", icon: <MonitorSmartphone />, badge: tabBadge("display") },
            ]}
          />

          <div {...tabPanelProps(TABS_ID, section)} className="focus:outline-none">
            {section === "general" && (
              <Card variant="static" padding="responsive" className="space-y-5">
                <CardHeader title="Basics" description="The title, description and thank-you message are shown to users." />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Internal name" required error={errors.name} hint="Only admins see this.">
                    <Input value={config.name} invalid={!!errors.name} onChange={(e) => change({ name: e.target.value })} />
                  </Field>
                  <Field label="Slug" required error={errors.slug} hint="Lowercase letters, numbers and hyphens.">
                    <Input
                      value={config.slug}
                      className="font-mono"
                      invalid={!!errors.slug}
                      onChange={(e) => change({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })}
                    />
                  </Field>
                </div>
                <Field label="Title shown to users" required error={errors.title}>
                  <Input value={config.title} invalid={!!errors.title} onChange={(e) => change({ title: e.target.value })} />
                </Field>
                <Field label="Description" error={errors.description} hint="Optional intro shown above the questions.">
                  <Textarea rows={2} value={config.description ?? ""} onChange={(e) => change({ description: e.target.value })} />
                </Field>
                <Field label="Thank-you message" required error={errors.successMessage}>
                  <Textarea
                    rows={2}
                    value={config.successMessage}
                    invalid={!!errors.successMessage}
                    onChange={(e) => change({ successMessage: e.target.value })}
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="min-w-0">
                    <span className="type-label block mb-1.5">Status</span>
                    <SegmentedControl<FormStatus>
                      aria-label="Status"
                      fullWidth
                      value={config.status}
                      onChange={(status) => change({ status })}
                      options={[
                        { value: "draft", label: "Draft" },
                        { value: "active", label: "Active", tone: "success" },
                        { value: "inactive", label: "Inactive" },
                      ]}
                    />
                    <p className="type-caption mt-1.5">Only active forms are shown to users.</p>
                  </div>
                  <StepperField
                    label="Priority"
                    hint="Higher wins when several forms match a page."
                    error={errors.priority}
                    value={config.priority}
                    min={0}
                    max={1000}
                    step={5}
                    onChange={(priority) => change({ priority })}
                  />
                </div>
              </Card>
            )}

            {section === "questions" && (
              <Card variant="static" padding="responsive" className="space-y-4">
                <CardHeader
                  title="Questions"
                  description={`Shown in this order. ${config.fields.length}/${MAX_FIELDS} used.`}
                  actions={
                    <Button
                      size="sm"
                      iconLeft={<Plus />}
                      disabled={config.fields.length >= MAX_FIELDS}
                      onClick={() =>
                        setEditing({
                          index: null,
                          field: { id: nextFieldId(config.fields), type: "short_text", label: "", required: false },
                        })
                      }
                    >
                      <span className="sm:hidden">Add</span>
                      <span className="hidden sm:inline">Add question</span>
                    </Button>
                  }
                />
                {errors.fields && <Alert tone="error">{errors.fields}</Alert>}
                {config.fields.length === 0 ? (
                  <EmptyState size="compact" title="No questions yet" description="Add at least one question." />
                ) : (
                  <QuestionList
                    fields={config.fields}
                    errors={errors}
                    onEdit={(index) => setEditing({ index, field: config.fields[index] })}
                    onMove={moveField}
                    onRemove={(index) => change({ fields: config.fields.filter((_, i) => i !== index) })}
                  />
                )}
              </Card>
            )}

            {section === "audience" && (
              <div className="space-y-4">
                <Card variant="static" padding="responsive" className="space-y-5">
                  <CardHeader title="Who and where" description="Routes use *, an exact /path, or a /prefix/* path." />
                  <div>
                    <span className="type-label block mb-1.5">Audience</span>
                    <SegmentedControl<Audience>
                      aria-label="Audience"
                      fullWidth="mobile"
                      value={config.targeting.audience}
                      onChange={(audience) => change({ targeting: { ...config.targeting, audience } })}
                      options={[
                        { value: "all", label: "Everyone" },
                        { value: "signed_in", label: "Signed in" },
                        { value: "signed_out", label: "Signed out" },
                      ]}
                    />
                  </div>
                  <RouteListEditor
                    label="Show on"
                    hint="Leave empty to allow every page."
                    routes={config.targeting.includeRoutes}
                    error={errors["targeting.includeRoutes"]}
                    onChange={(includeRoutes) => change({ targeting: { ...config.targeting, includeRoutes } })}
                  />
                  <RouteListEditor
                    label="Never show on"
                    hint={`${ALWAYS_EXCLUDED_ROUTES.join(", ")} are always excluded. Keep pages where people are mid-task here.`}
                    routes={config.targeting.excludeRoutes}
                    error={errors["targeting.excludeRoutes"]}
                    onChange={(excludeRoutes) => change({ targeting: { ...config.targeting, excludeRoutes } })}
                  />
                  <Field label="Test a path" hint={pathMatches ? "This form can appear here." : "This form will not appear here."}>
                    <Input
                      value={testPath}
                      className="font-mono"
                      onChange={(e) => setTestPath(e.target.value)}
                      trailing={
                        <Badge tone={pathMatches ? "success" : "neutral"} size="sm">
                          {pathMatches ? "Match" : "No match"}
                        </Badge>
                      }
                    />
                  </Field>
                </Card>

                <Card variant="static" padding="responsive" className="space-y-4">
                  <CardHeader
                    title="Schedule"
                    icon={<CalendarClock />}
                    description="Optional. Outside this window the form is hidden even when active."
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Starts">
                      <DateTimePicker
                        mode="datetime"
                        clearable
                        fullWidth
                        placeholder="Right away"
                        value={config.schedule.startsAt ?? null}
                        onChange={(v) => change({ schedule: { ...config.schedule, startsAt: v ?? undefined } })}
                      />
                    </Field>
                    <Field label="Ends" error={errors["schedule.endsAt"]}>
                      <DateTimePicker
                        mode="datetime"
                        clearable
                        fullWidth
                        placeholder="No end date"
                        value={config.schedule.endsAt ?? null}
                        min={config.schedule.startsAt}
                        onChange={(v) => change({ schedule: { ...config.schedule, endsAt: v ?? undefined } })}
                      />
                    </Field>
                  </div>
                </Card>
              </div>
            )}

            {section === "display" && (
              <div className="space-y-4">
                <Card variant="static" padding="responsive" className="space-y-5">
                  <OptionTiles<FormDisplay["mode"]>
                    legend="How people reach it"
                    dense
                    columns="grid-cols-1 sm:grid-cols-3"
                    value={config.display.mode}
                    onChange={(mode) => changeDisplay({ mode })}
                    options={[
                      { value: "prompt", label: MODE_LABELS.prompt, description: "A small card invites people after a while." },
                      { value: "both", label: MODE_LABELS.both, description: "Prompts once and stays available from links." },
                      { value: "passive", label: MODE_LABELS.passive, description: "Never prompts. Opened from the links below." },
                    ]}
                  />

                  {config.display.mode !== "passive" && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <StepperField
                        label="Wait before prompting"
                        hint="Seconds of active use, counted across pages."
                        error={errors["display.delaySeconds"]}
                        value={config.display.delaySeconds}
                        min={0}
                        max={3600}
                        step={30}
                        suffix="sec"
                        onChange={(delaySeconds) => changeDisplay({ delaySeconds })}
                      />
                      <StepperField
                        label="Minimum page views"
                        hint="In the current visit."
                        error={errors["display.minPageViews"]}
                        value={config.display.minPageViews}
                        min={0}
                        max={50}
                        suffix="views"
                        onChange={(minPageViews) => changeDisplay({ minPageViews })}
                      />
                      <StepperField
                        label="After “Maybe later”, wait"
                        error={errors["display.dismissCooldownDays"]}
                        value={config.display.dismissCooldownDays}
                        min={1}
                        max={365}
                        suffix="days"
                        onChange={(dismissCooldownDays) => changeDisplay({ dismissCooldownDays })}
                      />
                      <StepperField
                        label="Stop prompting after"
                        error={errors["display.maxDismissals"]}
                        value={config.display.maxDismissals}
                        min={1}
                        max={20}
                        suffix="dismissals"
                        onChange={(maxDismissals) => changeDisplay({ maxDismissals })}
                      />
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2 items-start">
                    <div className="min-w-0">
                      <span className="type-label block mb-1.5">After someone submits</span>
                      <SegmentedControl<FormDisplay["afterSubmit"]>
                        aria-label="After someone submits"
                        fullWidth
                        value={config.display.afterSubmit}
                        onChange={(afterSubmit) => changeDisplay({ afterSubmit })}
                        options={[
                          { value: "cooldown", label: "Ask again later" },
                          { value: "never_again", label: "Never again" },
                        ]}
                      />
                    </div>
                    {config.display.afterSubmit === "cooldown" && (
                      <StepperField
                        label="Ask again after"
                        error={errors["display.resubmitCooldownDays"]}
                        value={config.display.resubmitCooldownDays}
                        min={1}
                        max={3650}
                        step={15}
                        suffix="days"
                        onChange={(resubmitCooldownDays) => changeDisplay({ resubmitCooldownDays })}
                      />
                    )}
                  </div>

                  <Alert tone="info" icon={<Info />}>
                    Across all forms, people see at most one automatic prompt per visit and one every {GLOBAL_PROMPT_GAP_DAYS} days.
                    Prompts wait until the person is idle and never appear during a solve.
                  </Alert>
                </Card>

                {config.display.mode !== "prompt" && (
                  <Card variant="static" padding="responsive" className="space-y-4">
                    <CardHeader
                      title="Where the link appears"
                      description="Choose every place that shows a link to this form. Only pages that match the targeting show it."
                    />
                    <Field
                      label="Link text"
                      error={errors["display.entryLabel"]}
                      hint={`Up to ${ENTRY_LABEL_MAX} characters.`}
                    >
                      <Input
                        value={config.display.entryLabel ?? ""}
                        placeholder={DEFAULT_ENTRY_LABEL}
                        maxLength={ENTRY_LABEL_MAX}
                        onChange={(e) => changeDisplay({ entryLabel: e.target.value || undefined })}
                      />
                    </Field>
                    <div className="space-y-2">
                      {PLACEMENTS.map((p) => (
                        <SwitchRow
                          key={p}
                          label={PLACEMENT_LABELS[p].label}
                          description={PLACEMENT_LABELS[p].description}
                          checked={placements[p]}
                          onChange={(on) => changeDisplay({ placements: { ...placements, [p]: on } })}
                        />
                      ))}
                    </div>
                    {errors["display.placements"] && <Alert tone="error">{errors["display.placements"]}</Alert>}
                  </Card>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Live preview (wide screens) */}
        <aside className="hidden xl:block sticky top-4">
          <Card variant="static" padding="md" className="space-y-4 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain">
            <CardHeader title="Preview" description={config.title || "Untitled form"} />
            {preview}
          </Card>
        </aside>
      </div>

      {/* Mobile save bar */}
      <div className="sm:hidden mt-auto sticky bottom-0 z-(--z-sticky) -mx-4 -mb-4 px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] bg-(--surface) border-t border-(--border)">
        {dirty && <p className="type-caption mb-1.5">Unsaved changes</p>}
        <div className="grid grid-cols-2 gap-2">{actions("sm")}</div>
      </div>

      <QuestionModal
        field={editing?.field ?? null}
        isNew={editing?.index === null}
        others={config.fields.filter((_, i) => i !== editing?.index)}
        hasResponses={hasResponses}
        onClose={() => setEditing(null)}
        onSave={saveQuestion}
      />

      <Modal open={previewOpen} onClose={() => setPreviewOpen(false)} size="lg" mobile="sheet">
        <Modal.Header title={config.title || "Preview"} description="Preview only. Nothing is submitted." />
        <Modal.Body>{preview}</Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={() => setPreviewOpen(false)}>
            Close
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}
