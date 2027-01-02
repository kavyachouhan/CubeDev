"use client";

import { Suspense } from "react";
import AdminProtectedRoute from "@/components/admin/AdminProtectedRoute";
import AdminLayout from "@/components/admin/AdminLayout";
import AdminNotifications from "@/components/admin/AdminNotifications";
import { SkeletonCard } from "@/components/ui/Skeleton";

export default function AdminNotificationsPage() {
  return (
    <AdminProtectedRoute>
      <AdminLayout activeSection="notifications">
        <Suspense fallback={<SkeletonCard lines={6} />}>
          <AdminNotifications />
        </Suspense>
      </AdminLayout>
    </AdminProtectedRoute>
  );
}
