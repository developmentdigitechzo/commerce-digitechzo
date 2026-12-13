import { ButtonLink, EmptyState } from "@/components/ui";

export default function AppNotFound() {
  return (
    <EmptyState
      icon="stores"
      title="Not found"
      body="This page does not exist, or you do not have access."
      action={
        <ButtonLink variant="secondary" href="/app/stores">
          Back to stores
        </ButtonLink>
      }
    />
  );
}
