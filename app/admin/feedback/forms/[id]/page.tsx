"use client";

import { useParams } from "next/navigation";
import AdminProtectedRoute from "@/components/admin/AdminProtectedRoute";
import AdminLayout from "@/components/admin/AdminLayout";
import { FormEditor } from "@/components/admin/feedback/FormEditor";
import type { Id } from "@/convex/_generated/dataModel";

/** /admin/feedback/forms/new creates a form; /admin/feedback/forms/<id> edits one. */
export default function AdminFeedbackFormPage() {
  const { id } = useParams<{ id: string }>();
  const formId = id === "new" ? null : (id as Id<"feedbackForms">);
  return (
    <AdminProtectedRoute>
      <AdminLayout activeSection="feedback">
        <FormEditor key={id} formId={formId} />
      </AdminLayout>
    </AdminProtectedRoute>
  );
}
