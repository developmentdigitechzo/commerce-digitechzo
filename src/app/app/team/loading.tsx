import { Card, Skeleton } from "@/components/ui";

export default function TeamLoading() {
  return (
    <div aria-busy="true" aria-label="Loading team">
      <Skeleton className="mb-5 h-8 w-40" />
      <Card className="mb-5 p-4">
        <Skeleton className="h-11 w-full" />
      </Card>
      <Card className="p-4">
        <Skeleton className="mb-3 h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </Card>
    </div>
  );
}
