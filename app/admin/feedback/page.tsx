"use client";

import { Suspense } from "react";
import AdminProtectedRoute from "@/components/admin/AdminProtectedRoute";
import AdminLayout from "@/components/admin/AdminLayout";
import AdminFeedback from "@/components/admin/AdminFeedback";
import { SkeletonCard } from "@/components/ui/Skeleton";

export default function AdminFeedbackPage() {
  return (
    <AdminProtectedRoute>
      <AdminLayout activeSection="feedback">
        <Suspense fallback={<SkeletonCard lines={6} />}>
          <AdminFeedback />
        </Suspense>
      </AdminLayout>
    </AdminProtectedRoute>
  );
}
