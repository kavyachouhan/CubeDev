"use client";

import { useId, useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import {
  Alert,
  Button,
  Field,
  Input,
  Modal,
  NumberStepper,
  SelectMenu,
  Textarea,
} from "@/components/ui";
import { normalizeNotation } from "@/lib/algorithms/import-set";
import { useAdminAction } from "../useAdminAction";

interface EditCaseModalProps {
  setId: Id<"algorithmSets">;
  /** Omit to add a new case. */
  caseItem?: Doc<"algorithmCases">;
  /** Slugs of the set's other cases; links need them to be different. */
  slugsInUse: string[];
  onClose: () => void;
}

type Starter = "default" | "yes" | "no";

const slugify = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Mount to open. */
export function EditCaseModal({ setId, caseItem, slugsInUse, onClose }: EditCaseModalProps) {
  const formId = useId();
  const run = useAdminAction();
  const createCase = useMutation(api.adminAlgorithms.createCase);
  const updateCase = useMutation(api.adminAlgorithms.updateCase);
  const [caseName, setCaseName] = useState(caseItem?.caseName ?? "");
  // Undefined until typed, so a new case's slug follows its name.
  const [typedSlug, setTypedSlug] = useState(caseItem?.slug);
  const [notation, setNotation] = useState("");
  const [tips, setTips] = useState(caseItem?.recognition.join("\n") ?? "");
  const [difficulty, setDifficulty] = useState(caseItem?.difficulty ?? 5);
  const [frequency, setFrequency] = useState(caseItem?.frequency ?? 3);
  const [order, setOrder] = useState(caseItem?.order ?? 1);
  const [group, setGroup] = useState(caseItem?.group ?? "");
  const [starter, setStarter] = useState<Starter>(
    caseItem?.isStarter === undefined ? "default" : caseItem.isStarter ? "yes" : "no",
  );
  const [saving, setSaving] = useState(false);

  const slug = typedSlug ?? slugify(caseName);
  const slugTaken = slugsInUse.includes(slug);
  const moves = normalizeNotation(notation);
  const isComplete =
    caseName.trim() !== "" && slug !== "" && !slugTaken && (caseItem || notation.trim() !== "");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!isComplete || saving) return;
    setSaving(true);
    const fields = {
      caseName: caseName.trim(),
      slug,
      recognition: tips
        .split("\n")
        .map((tip) => tip.trim())
        .filter(Boolean),
      difficulty,
      frequency,
    };
    const groupOverride = group.trim() || null;
    const starterOverride = starter === "default" ? null : starter === "yes";
    const saved = await run("save_case", caseItem ? "Case saved" : "Case added", () =>
      caseItem
        ? updateCase({
            caseId: caseItem._id,
            ...fields,
            order,
            group: groupOverride,
            isStarter: starterOverride,
          })
        : createCase({
            setId,
            ...fields,
            notation,
            moveCount: moves?.split(" ").length,
            group: groupOverride ?? undefined,
            isStarter: starterOverride ?? undefined,
          }),
    );
    if (saved) onClose();
    else setSaving(false);
  };

  return (
    <Modal open onClose={onClose} size="lg" mobile="fullscreen">
      <Modal.Header
        title={caseItem ? "Edit case" : "Add case"}
        description={caseItem ? undefined : "It's added to the end of the set."}
      />
      <Modal.Body>
        <form id={formId} onSubmit={submit} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Name" required>
              <Input
                value={caseName}
                onChange={(event) => setCaseName(event.target.value)}
                placeholder="e.g. T Perm"
                data-autofocus
              />
            </Field>
            <Field
              label="Slug"
              error={slugTaken ? "Another case in this set uses this slug" : undefined}
              hint="Used in the page address."
            >
              <Input value={slug} onChange={(event) => setTypedSlug(event.target.value)} />
            </Field>
          </div>

          {!caseItem && (
            <>
              <Field label="Recommended algorithm" required hint="You can add alternatives later.">
                <Textarea
                  value={notation}
                  onChange={(event) => setNotation(event.target.value)}
                  placeholder="R U R' U' R' F R2 U' R' U' R U R' F'"
                  rows={2}
                  maxLength={500}
                  className="type-time text-sm! resize-none"
                />
              </Field>
              {notation.trim() && !moves && (
                <Alert tone="warning">
                  This isn&apos;t standard notation, so the cube preview won&apos;t work.
                </Alert>
              )}
            </>
          )}

          <Field label="Recognition tips" hint="One per line.">
            <Textarea
              value={tips}
              onChange={(event) => setTips(event.target.value)}
              placeholder={"Headlights on the left\nBar on the front"}
              rows={3}
            />
          </Field>

          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Group" hint="Heading on the set page. Leave empty for the default.">
              <Input
                value={group}
                onChange={(event) => setGroup(event.target.value)}
                maxLength={60}
                placeholder="e.g. Edges only"
              />
            </Field>
            <div>
              <p className="type-label mb-1.5">Starter case</p>
              <SelectMenu
                label="Starter case"
                value={starter}
                onChange={setStarter}
                options={[
                  { value: "default", label: "Default" },
                  { value: "yes", label: "Yes, show under Beginner" },
                  { value: "no", label: "No" },
                ]}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-x-8 gap-y-4">
            <div>
              <p className="type-label mb-1.5">Difficulty</p>
              <NumberStepper
                aria-label="Difficulty"
                value={difficulty}
                onChange={setDifficulty}
                min={1}
                max={10}
                suffix="/ 10"
              />
            </div>
            <div>
              <p className="type-label mb-1.5">Frequency</p>
              <NumberStepper
                aria-label="Frequency"
                value={frequency}
                onChange={setFrequency}
                min={1}
                // Some seeded cases go past 5; saving must not change them by accident.
                max={Math.max(5, caseItem?.frequency ?? 0)}
                suffix="/ 5"
              />
            </div>
            {caseItem && (
              <div>
                <p className="type-label mb-1.5">Position in set</p>
                <NumberStepper
                  aria-label="Position in set"
                  value={order}
                  onChange={setOrder}
                  min={0}
                  max={9999}
                />
              </div>
            )}
          </div>
          <p className="type-caption">
            New cases are learned starter first, then most frequent, then easiest.
          </p>
        </form>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button
          type="submit"
          form={formId}
          disabled={!isComplete}
          loading={saving}
          loadingText="Saving…"
        >
          {caseItem ? "Save" : "Add case"}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
