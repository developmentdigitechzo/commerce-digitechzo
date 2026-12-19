import { redirect } from "next/navigation";
import { getPlatformAdmin } from "@/server/auth/platform-session";
import { PlatformLoginForm } from "./login-form";
import { StaffAuthShell } from "./shell";

export const metadata = { title: "Staff sign in" };

export default async function PlatformLoginPage() {
  if (await getPlatformAdmin()) redirect("/platform");
  return (
    <StaffAuthShell eyebrow="DigiTechzo staff only · Step 1 of 2" title="Platform sign in">
      <PlatformLoginForm />
    </StaffAuthShell>
  );
}
