import { Skeleton } from "@/components/ui";
import { S } from "./strings";

export default function Loading() {
  return (
    <div className="flex flex-col gap-5" role="status" aria-label={S.loading}>
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
