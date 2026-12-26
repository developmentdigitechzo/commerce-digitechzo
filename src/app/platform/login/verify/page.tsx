import Link from "@/components/link";
import { redirect } from "next/navigation";
import { getPlatformAdmin, readPlatformPendingToken } from "@/server/auth/platform-session";
import { getDb } from "@/server/db/client";
import { getPendingSignInKind } from "@/server/modules/platform-2fa";
import { StaffAuthShell } from "../shell";
import { VerifyForm } from "./verify-form";

export const metadata = { title: "Enter your code" };

export default async function PlatformVerifyPage() {
  if (await getPlatformAdmin()) redirect("/platform");
  const token = await readPlatformPendingToken();
  const kind = token ? await getPendingSignInKind(await getDb(), token) : null;
  if (kind === "enrol" || kind === "enrolled") redirect("/platform/login/enrol");
  if (kind !== "verify") {
    return (
      <StaffAuthShell eyebrow="DigiTechzo staff only" title="Sign-in step expired">
        <p className="text-sm text-graphite-700">For your safety the code step only lasts 5 minutes and works once. Please sign in again.</p>
        <Link href="/platform/login" className="mt-5 inline-flex min-h-11 items-center text-sm font-medium text-accent-700 underline">
          Back to sign in
        </Link>
      </StaffAuthShell>
    );
  }
  return (
    <StaffAuthShell eyebrow="DigiTechzo staff only · Step 2 of 2" title="Enter your code">
      <VerifyForm />
    </StaffAuthShell>
  );
}
