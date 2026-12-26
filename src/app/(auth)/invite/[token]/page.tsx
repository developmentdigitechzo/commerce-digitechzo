import Link from "@/components/link";
import { getSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { describeInvitation } from "@/server/modules/team";
import { signOutAction } from "@/server/actions/auth";
import { Alert, ButtonLink, Card, buttonClass } from "@/components/ui";
import { AcceptNewForm, AcceptSignedInForm, AcceptSignInForm } from "./accept-forms";

export const metadata = { title: "Join a workspace", referrer: "no-referrer", robots: { index: false, follow: false } };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await describeInvitation(await getDb(), token);
  const session = await getSession();

  if (view.state !== "ready") {
    return (
      <Card className="p-6 sm:p-8">
        <h1 className="text-xl font-semibold text-navy-900">Invitation</h1>
        <div className="mt-4 flex flex-col gap-4">
          <Alert tone="warning">
            {view.state === "expired"
              ? `This invitation to ${view.organizationName} has expired. Ask the workspace owner to resend it.`
              : "This invitation is no longer valid. It may have been used, revoked or replaced. Ask the workspace owner to send a new one."}
          </Alert>
          <ButtonLink href="/login" variant="secondary">
            Go to sign in
          </ButtonLink>
        </div>
      </Card>
    );
  }

  const signedInAs = session?.user.email ?? null;
  const sameAddress = signedInAs === view.email;
  return (
    <Card className="p-6 sm:p-8">
      <h1 className="text-xl font-semibold text-navy-900">Join {view.organizationName}</h1>
      <p className="mt-1 text-sm text-graphite-700">
        You were invited as <strong>{view.roleLabel}</strong>. The invitation is for <strong>{view.email}</strong>.
      </p>
      <div className="mt-6 flex flex-col gap-4">
        {signedInAs && sameAddress && <AcceptSignedInForm token={token} organizationName={view.organizationName} />}
        {signedInAs && !sameAddress && (
          <>
            <Alert tone="warning">
              You are signed in as {signedInAs}, but this invitation is for {view.email}. Sign out, then open the link again.
            </Alert>
            <form action={signOutAction}>
              <button type="submit" className={buttonClass("secondary", "w-full")}>
                Sign out
              </button>
            </form>
          </>
        )}
        {!signedInAs && view.accountExists && (
          <>
            <p className="text-sm text-graphite-700">You already have an account with this address. Enter your password to join.</p>
            <AcceptSignInForm token={token} />
          </>
        )}
        {!signedInAs && !view.accountExists && (
          <>
            <p className="text-sm text-graphite-700">Create your account to join. Your email address is already set.</p>
            <AcceptNewForm token={token} />
          </>
        )}
      </div>
      <p className="mt-6 text-xs text-graphite-500">
        Only this workspace is shared with you.{" "}
        <Link href="/login" className="font-medium text-accent-700 hover:underline">
          Sign in instead
        </Link>
      </p>
    </Card>
  );
}
