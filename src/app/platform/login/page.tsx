import { redirect } from "next/navigation";
import { Card, Logo } from "@/components/ui";
import { getPlatformAdmin } from "@/server/auth/platform-session";
import { PlatformLoginForm } from "./login-form";

export const metadata = { title: "Staff sign in" };

export default async function PlatformLoginPage() {
  if (await getPlatformAdmin()) redirect("/platform");
  return (
    <div className="flex min-h-dvh flex-col items-center bg-graphite-50 px-5 py-10">
      <div className="mb-8 text-navy-900">
        <Logo />
      </div>
      <main className="w-full max-w-md">
        <Card className="p-6 sm:p-8">
          <p className="text-xs font-medium text-graphite-500">DigiTechzo staff only</p>
          <h1 className="mt-0.5 text-xl font-semibold text-navy-900">Platform sign in</h1>
          <div className="mt-6">
            <PlatformLoginForm />
          </div>
        </Card>
      </main>
    </div>
  );
}
