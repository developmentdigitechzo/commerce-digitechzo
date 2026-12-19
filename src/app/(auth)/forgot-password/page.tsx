import Link from "next/link";
import { Card } from "@/components/ui";
import { ForgotPasswordForm } from "./forgot-form";

export const metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  return (
    <Card className="p-6 sm:p-8">
      <h1 className="text-xl font-semibold text-navy-900">Forgot your password?</h1>
      <p className="mt-1 text-sm text-graphite-700">Enter your email address and we will queue a link to choose a new password.</p>
      <div className="mt-6">
        <ForgotPasswordForm />
      </div>
      <p className="mt-6 text-sm text-graphite-700">
        <Link href="/login" className="inline-flex min-h-11 items-center font-medium text-accent-700 hover:underline">
          Back to sign in
        </Link>
      </p>
    </Card>
  );
}
