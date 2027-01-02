"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import AdminProtectedRoute from "@/components/admin/AdminProtectedRoute";
import AdminLayout from "@/components/admin/AdminLayout";
import { BroadcastPage } from "@/components/admin/notifications/BroadcastPage";
import { SkeletonCard } from "@/components/ui/Skeleton";

/** /admin/notifications/broadcasts/new writes a broadcast; /<id> edits or follows one. */
export default function AdminBroadcastPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <AdminProtectedRoute>
      <AdminLayout activeSection="notifications">
        <Suspense fallback={<SkeletonCard lines={6} />}>
          <BroadcastPage key={id} id={id === "new" ? null : id} />
        </Suspense>
      </AdminLayout>
    </AdminProtectedRoute>
  );
}
