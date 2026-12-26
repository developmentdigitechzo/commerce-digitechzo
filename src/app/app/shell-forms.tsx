"use client";

import { useFormStatus } from "react-dom";
import { signOutAction } from "@/server/actions/auth";
import { switchWorkspaceAction } from "@/server/actions/workspace";
import { Icon, StatusGlyph } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { Select, cx } from "@/components/ui";

function SignOutButton({ rail }: { rail: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      title={rail ? "Sign out" : undefined}
      className={cx(
        "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-graphite-600 transition-colors duration-150 hover:bg-graphite-100 hover:text-graphite-900 lg:min-h-9",
        rail && "lg:justify-center lg:px-0",
      )}
    >
      {pending ? <StatusGlyph icon="spinner" size="md" /> : <Icon name="signOut" className="text-graphite-500" />}
      <span className={cx(rail && "lg:sr-only")}>{pending ? "Signing out…" : "Sign out"}</span>
    </button>
  );
}

export function SignOutForm({ rail }: { rail: boolean }) {
  return (
    <form action={signOutAction} className="mt-1">
      <SignOutButton rail={rail} />
    </form>
  );
}

/** Shown only to people who belong to more than one workspace (their own and one they were invited to). */
export function WorkspaceSwitcher({ workspaces, activeId }: { workspaces: { id: string; name: string }[]; activeId: string }) {
  return (
    <form action={switchWorkspaceAction} className="mb-1 flex items-end gap-2 px-2" data-testid="workspace-switcher">
      <label className="min-w-0 flex-1 text-xs font-medium text-graphite-600">
        Workspace
        <Select key={activeId} name="tenantId" defaultValue={activeId}>
          {workspaces.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </Select>
      </label>
      <SubmitButton variant="secondary" size="sm" pendingLabel="Opening…">
        Open
      </SubmitButton>
    </form>
  );
}
