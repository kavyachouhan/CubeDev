"use client";

import { useMutation, useQuery } from "convex/react";
import { Archive, CheckCircle2, Inbox } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/Badge";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Modal } from "@/components/ui/Modal";
import { SkeletonText } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { formatAnswer } from "@/lib/feedback/analytics";
import { REVIEW_STATUS_TONE, convexErrorMessage, formatDateTime } from "./shared";

type ReviewStatus = "new" | "reviewed" | "archived";

/** One submission with every answer; fullscreen on mobile. */
export function ResponseDetail({
  responseId,
  onClose,
}: {
  responseId: Id<"feedbackResponses"> | null;
  onClose: () => void;
}) {
  const response = useQuery(api.feedbackAnalytics.getResponse, responseId ? { responseId } : "skip");
  const setReviewStatus = useMutation(api.feedbackAnalytics.setReviewStatus);
  const toast = useToast();

  const mark = async (status: ReviewStatus) => {
    if (!responseId) return;
    try {
      await setReviewStatus({ responseIds: [responseId], status });
      toast.success(status === "new" ? "Marked as new" : status === "reviewed" ? "Marked as reviewed" : "Archived");
    } catch (error) {
      toast.error(convexErrorMessage(error));
    }
  };

  return (
    <Modal open={!!responseId} onClose={onClose} size="lg" mobile="fullscreen">
      <Modal.Header
        title="Response"
        description={response ? `${response.formName} · ${formatDateTime(response.createdAt)}` : undefined}
      />
      <Modal.Body>
        {response === undefined && <SkeletonText lines={6} />}
        {response === null && <p className="type-body">This response no longer exists.</p>}
        {response && (
          <div className="space-y-5">
            <dl className="grid grid-cols-2 gap-3 text-sm font-inter">
              <div className="min-w-0">
                <dt className="type-caption">From</dt>
                <dd className="text-(--text-primary) truncate">
                  {response.userName ?? "Anonymous"}
                  {response.userWcaId ? ` · ${response.userWcaId}` : ""}
                </dd>
              </div>
              <div>
                <dt className="type-caption">Status</dt>
                <dd>
                  <Badge tone={REVIEW_STATUS_TONE[response.reviewStatus]} size="sm">
                    {response.reviewStatus}
                  </Badge>
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="type-caption">Page</dt>
                <dd className="text-(--text-primary) truncate">{response.route ?? "—"}</dd>
              </div>
              <div>
                <dt className="type-caption">Form version</dt>
                <dd className="text-(--text-primary)">
                  {response.formVersion ?? `legacy (${response.surveyVersion})`}
                </dd>
              </div>
            </dl>
            <ol className="space-y-4">
              {response.fields.map((field) => {
                const value = formatAnswer(field, response.answers[field.id]);
                return (
                  <li key={field.id}>
                    <p className="type-label">{field.label}</p>
                    <p className="mt-1 text-sm font-inter whitespace-pre-wrap break-words text-(--text-secondary)">
                      {value || <span className="text-(--text-muted)">No answer</span>}
                    </p>
                  </li>
                );
              })}
            </ol>
            {response.userAgent && <p className="type-caption break-all">{response.userAgent}</p>}
          </div>
        )}
      </Modal.Body>
      {response && (
        <Modal.Footer>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between w-full">
            <span className="type-label">Review status</span>
            <SegmentedControl<ReviewStatus>
              aria-label="Review status"
              fullWidth="mobile"
              value={response.reviewStatus}
              onChange={mark}
              options={[
                { value: "new", label: "New", icon: <Inbox /> },
                { value: "reviewed", label: "Reviewed", icon: <CheckCircle2 />, tone: "success" },
                { value: "archived", label: "Archived", icon: <Archive /> },
              ]}
            />
          </div>
        </Modal.Footer>
      )}
    </Modal>
  );
}
