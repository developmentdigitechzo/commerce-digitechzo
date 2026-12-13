/**
 * Plain-language wording for automation runs. Honest by construction: there is no live messaging
 * provider, so the strongest thing a send step can ever say is "sent to the test outbox". The word
 * "delivered" must never appear here.
 */
const TEST_OUTBOX_PREFIX = "outbox_";

export function describeStepOutcome(outcome: string, detail?: string | null): string {
  switch (outcome) {
    case "sent":
      return detail?.startsWith(TEST_OUTBOX_PREFIX)
        ? "Sent to test outbox (not delivered to anyone)"
        : "Handed to the message sender (delivery not confirmed)";
    case "deferred_quiet_hours":
      return "Waiting: quiet hours. Not sent yet";
    case "deferred_time_budget":
      return "Waiting for the next worker pass. Not sent yet";
    case "blocked_no_timezone":
      return "Needs attention: store time zone is not set. Nothing was sent";
    case "skipped_no_consent":
      return "Skipped: no consent on record";
    case "skipped_no_contact":
      return "Skipped: no valid contact";
    case "stopped":
      return "Stopped by a stop rule";
    case "task_recorded":
      return "Task recorded";
    case "scheduled":
      return "Delay scheduled";
    case "send_retryable":
      return "Send failed, will retry";
    case "send_permanent":
      return "Send failed";
    case "send_not_configured":
      return "Needs attention: no messaging provider connected";
    default:
      return outcome;
  }
}

export function describeRunWaiting(status: string, waitingReason: string | null, nextRunAt: Date | null): string | null {
  if (status !== "queued") return null;
  const when = nextRunAt ? ` until ${nextRunAt.toISOString()}` : "";
  if (waitingReason === "quiet_hours") return `Waiting${when} (quiet hours). Not sent yet`;
  if (waitingReason === "worker_time_budget") return "Waiting for the next worker pass. Not sent yet";
  return `Queued${when}`;
}
