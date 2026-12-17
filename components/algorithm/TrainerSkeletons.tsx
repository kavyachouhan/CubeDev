import { Skeleton, SkeletonCard, SkeletonList, SkeletonStats } from "@/components/ui";

/*
 * Loading states for the trainer screens. Each mirrors its screen's layout;
 * TrainerShell provides the page padding.
 */

function HeaderSkeleton() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-4 w-72 max-w-full" />
    </div>
  );
}

function CardGridSkeleton({ count }: { count: number }) {
  return (
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonCard key={i} lines={3} />
      ))}
    </div>
  );
}

export function TodaySkeleton() {
  return (
    <div className="space-y-4 md:space-y-6">
      <HeaderSkeleton />
      <Skeleton className="h-28 w-full" radius="card" />
      <div className="grid gap-3 sm:gap-4 md:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-28 w-full" radius="card" />
        ))}
      </div>
      <div className="grid gap-4 md:gap-6 lg:grid-cols-2">
        <Skeleton className="h-52 w-full" radius="card" />
        <Skeleton className="h-52 w-full" radius="card" />
      </div>
    </div>
  );
}

export function LibrarySkeleton() {
  return (
    <div className="space-y-6 md:space-y-8">
      <HeaderSkeleton />
      <Skeleton className="h-10 w-full" radius="control" />
      <CardGridSkeleton count={3} />
      <CardGridSkeleton count={6} />
    </div>
  );
}

export function SetSkeleton() {
  return (
    <div className="space-y-4 md:space-y-6">
      <HeaderSkeleton />
      <Skeleton className="h-24 w-full" radius="card" />
      <Skeleton className="h-10 w-full" radius="control" />
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {Array.from({ length: 12 }, (_, i) => (
          <Skeleton key={i} className="h-20 w-full" radius="card" />
        ))}
      </div>
    </div>
  );
}

export function CustomSetSkeleton() {
  return (
    <div className="space-y-4 md:space-y-6">
      <HeaderSkeleton />
      <Skeleton className="h-24 w-full" radius="card" />
      <SkeletonList rows={5} />
    </div>
  );
}

export function CaseSkeleton() {
  return (
    <div className="max-w-5xl mx-auto space-y-4 md:space-y-6">
      <HeaderSkeleton />
      <div className="grid lg:grid-cols-2 gap-4 md:gap-6">
        <Skeleton className="h-96 w-full" radius="card" />
        <Skeleton className="h-96 w-full" radius="card" />
      </div>
    </div>
  );
}

export function PracticeSkeleton() {
  return (
    <div className="space-y-4 md:space-y-6">
      <HeaderSkeleton />
      <Skeleton className="h-2 w-full" radius="full" />
      <Skeleton className="h-112 w-full max-w-2xl mx-auto" radius="card" />
    </div>
  );
}

export function ProgressSkeleton() {
  return (
    <div className="space-y-4 md:space-y-6">
      <HeaderSkeleton />
      <Skeleton className="h-28 w-full" radius="card" />
      <SkeletonStats count={4} />
      <div className="grid gap-4 md:gap-6 lg:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-72 w-full" radius="card" />
        ))}
      </div>
    </div>
  );
}
