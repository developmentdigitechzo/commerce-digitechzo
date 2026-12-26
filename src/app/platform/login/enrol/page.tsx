import Link from "@/components/link";
import { redirect } from "next/navigation";
import { getPlatformAdmin, readPlatformPendingToken } from "@/server/auth/platform-session";
import { getDb } from "@/server/db/client";
import { getEnrolmentView, getPendingSignInKind } from "@/server/modules/platform-2fa";
import { StaffAuthShell } from "../shell";
import { EnrolForm } from "./enrol-form";

export const metadata = { title: "Set up two-step sign-in" };

/** Reachable only with the pending-sign-in cookie of an admin who has not set up two-step yet. */
export default async function PlatformEnrolPage() {
  if (await getPlatformAdmin()) redirect("/platform");
  const token = await readPlatformPendingToken();
  const db = await getDb();
  const view = token ? await getEnrolmentView(db, token) : null;
  if (!view) {
    if (token && (await getPendingSignInKind(db, token)) === "verify") redirect("/platform/login/verify");
    return (
      <StaffAuthShell eyebrow="DigiTechzo staff only" title="Set-up step expired">
        <p className="text-sm text-graphite-700">For your safety the set-up step lasts 15 minutes. Please sign in again with your password to start over.</p>
        <Link href="/platform/login" className="mt-5 inline-flex min-h-11 items-center text-sm font-medium text-accent-700 underline">
          Back to sign in
        </Link>
      </StaffAuthShell>
    );
  }
  return (
    <StaffAuthShell eyebrow="DigiTechzo staff only · Required before first use" title="Set up two-step sign-in" wide>
      <EnrolForm view={view.state === "enrol" ? { secret: view.secret, otpauthUri: view.otpauthUri, email: view.email } : null} />
    </StaffAuthShell>
  );
}
