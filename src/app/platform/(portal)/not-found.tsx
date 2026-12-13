import { ButtonLink, EmptyState } from "@/components/ui";

export default function PlatformNotFound() {
  return (
    <EmptyState
      icon="stores"
      title="Not found"
      body="This organization does not exist."
      action={
        <ButtonLink variant="secondary" href="/platform/tenants">
          Back to organizations
        </ButtonLink>
      }
    />
  );
}
