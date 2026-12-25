/**
 * Brings the first field marked invalid into view and focuses it, so a failed save is never silent on a small
 * screen. Returns false when the form marks no field (the caller then shows its message where the button is).
 */
export function focusFirstError(root: ParentNode | null | undefined): boolean {
  const field = root?.querySelector<HTMLElement>('[aria-invalid="true"]');
  if (!field) return false;
  field.scrollIntoView({ block: "center" });
  field.focus({ preventScroll: true });
  return true;
}
