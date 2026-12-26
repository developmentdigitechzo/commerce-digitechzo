"use client";

import { useActionState, useState } from "react";
import { Alert, Button } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { blogTransitionAction } from "@/server/actions/blog";
import type { FormState } from "@/server/actions/result";

const initial: FormState = { ok: false };

type Op = "publish" | "unpublish" | "archive" | "restore";
const COPY: Record<Op, { label: string; ask: string; confirm: string; variant: "primary" | "secondary" | "danger" }> = {
  publish: { label: "Publish", ask: "Publish this post? Shoppers will be able to read it on your storefront blog.", confirm: "Yes, publish", variant: "primary" },
  unpublish: { label: "Unpublish", ask: "Unpublish this post? It will disappear from your storefront and become a draft.", confirm: "Yes, unpublish", variant: "secondary" },
  archive: { label: "Archive", ask: "Archive this post? It will no longer be visible to shoppers.", confirm: "Yes, archive", variant: "secondary" },
  restore: { label: "Restore as draft", ask: "Restore this post as a draft?", confirm: "Yes, restore", variant: "secondary" },
};

/** One status change with an explicit confirmation step. The page re-reads the saved status; nothing is assumed. */
function OneOp({ storeId, postId, op }: { storeId: string; postId: string; op: Op }) {
  const [state, action] = useActionState(blogTransitionAction, initial);
  const [asking, setAsking] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const c = COPY[op];
  if (!asking) {
    return (
      <div>
        <Button type="button" variant={c.variant} onClick={() => setAsking(true)} data-testid={`blog-${op}`}>{c.label}</Button>
        {state.message && <div className="mt-2"><Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert></div>}
      </div>
    );
  }
  return (
    <form
      action={action}
      onSubmit={(e) => {
        const edited = op === "publish" && document.querySelector('[data-testid="blog-form"][data-unsaved]') !== null;
        setUnsaved(edited);
        if (edited) e.preventDefault();
      }}
      className="flex flex-col gap-2 rounded-2xl bg-hue-soft p-4" data-testid={`blog-${op}-confirm`}>
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="postId" value={postId} />
      <input type="hidden" name="op" value={op} />
      <p className="text-sm text-graphite-900">{c.ask}</p>
      {unsaved && <Alert tone="warning">You have changes that are not saved. Press Save changes first, then publish.</Alert>}
      <div className="flex flex-wrap gap-2">
        <SubmitButton variant={c.variant} pendingLabel="Working…">{c.confirm}</SubmitButton>
        <Button type="button" variant="secondary" onClick={() => setAsking(false)}>Cancel</Button>
      </div>
    </form>
  );
}

export function StatusPanel({ storeId, postId, ops }: { storeId: string; postId: string; ops: Op[] }) {
  return (
    <div className="flex flex-col gap-3">
      {ops.map((op) => (
        <OneOp key={op} storeId={storeId} postId={postId} op={op} />
      ))}
    </div>
  );
}
