import Link from "@/components/link";
import { getDb } from "@/server/db/client";
import { checkTokenUsable } from "@/server/modules/account-recovery";
import { Alert, ButtonLink, Card } from "@/components/ui";
import { ConfirmEmailForm } from "./confirm-form";

export const metadata = { title: "Confirm your email", referrer: "no-referrer", robots: { index: false, follow: false } };

/** The link only SHOWS a button. Opening it (mail scanners, previews) changes nothing; the click confirms. */
export default async function VerifyEmailPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const usable = await checkTokenUsable(await getDb(), "email_verify", token);
  return (
    <Card className="p-6 sm:p-8">
      <h1 className="text-xl font-semibold text-navy-900">Confirm your email</h1>
      {usable ? (
        <div className="mt-4">
          <ConfirmEmailForm token={token} />
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-4">
          <Alert tone="warning">This confirmation link is invalid, already used or expired. Sign in and ask for a new one from the banner at the top.</Alert>
          <ButtonLink href="/login">Sign in</ButtonLink>
        </div>
      )}
      <p className="mt-6 text-sm text-graphite-700">
        <Link href="/app" className="inline-flex min-h-11 items-center font-medium text-accent-700 hover:underline">
          Go to your workspace
        </Link>
      </p>
    </Card>
  );
}
