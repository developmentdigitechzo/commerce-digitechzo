import Link from "@/components/link";
import { Alert, Card } from "@/components/ui";
import { emailDeliveryState } from "@/server/email/provider";
import { ForgotPasswordForm } from "./forgot-form";

export const metadata = { title: "Forgot password" };

/** Reads the server's email setting on every request, never at build time. */
export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  return (
    <Card className="p-6 sm:p-8">
      <h1 className="text-xl font-semibold text-navy-900">Forgot your password?</h1>
      {emailDeliveryState() === "not_configured" ? (
        <div className="mt-4">
          <Alert tone="warning" title="Reset links cannot be sent yet">
            Email sending is not connected on this server, so no link would reach you. <Link href="/contact" className="font-medium underline">Contact us</Link> to get back into your account.
          </Alert>
        </div>
      ) : (
        <>
          <p className="mt-1 text-sm text-graphite-700">Enter your email address and we will queue a link to choose a new password.</p>
          <div className="mt-6">
            <ForgotPasswordForm />
          </div>
        </>
      )}
      <p className="mt-6 text-sm text-graphite-700">
        <Link href="/login" className="inline-flex min-h-11 items-center font-medium text-accent-700 hover:underline">
          Back to sign in
        </Link>
      </p>
    </Card>
  );
}
