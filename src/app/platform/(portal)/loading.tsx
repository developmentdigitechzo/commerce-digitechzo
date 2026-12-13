import { Skeleton } from "@/components/ui";

export default function PlatformLoading() {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading</span>
      <Skeleton className="mb-5 h-7 w-48" />
      <Skeleton className="mb-5 h-16 w-full" />
      <div className="grid gap-5 lg:grid-cols-2">
        <Skeleton className="h-56 w-full" />
        <Skeleton className="h-56 w-full" />
      </div>
    </div>
  );
}
