import Link from "@/components/link";
import { getDb } from "@/server/db/client";
import { checkTokenUsable } from "@/server/modules/account-recovery";
import { Alert, ButtonLink, Card } from "@/components/ui";
import { ResetPasswordForm } from "./reset-form";

export const metadata = { title: "Choose a new password", referrer: "no-referrer", robots: { index: false, follow: false } };

export default async function ResetPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const usable = await checkTokenUsable(await getDb(), "password_reset", token);
  return (
    <Card className="p-6 sm:p-8">
      <h1 className="text-xl font-semibold text-navy-900">Choose a new password</h1>
      {usable ? (
        <div className="mt-6">
          <ResetPasswordForm token={token} />
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-4">
          <Alert tone="warning">This reset link is invalid or has expired. Links work once and last 1 hour.</Alert>
          <ButtonLink href="/forgot-password">Request a new link</ButtonLink>
          <Link href="/login" className="inline-flex min-h-11 items-center text-sm font-medium text-accent-700 hover:underline">
            Back to sign in
          </Link>
        </div>
      )}
    </Card>
  );
}
