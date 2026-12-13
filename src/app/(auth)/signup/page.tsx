import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/server/auth/session";
import { Card } from "@/components/ui";
import { SignUpForm } from "./signup-form";

export const metadata = { title: "Create your account" };

export default async function SignUpPage() {
  if ((await getSession())?.context) redirect("/app");
  return (
    <Card className="p-6 sm:p-8">
      <h1 className="text-xl font-semibold text-navy-900">Create your account</h1>
      <p className="mt-1 text-sm text-graphite-700">
        One workspace for your business. You choose to create a new store or connect an existing one next.
      </p>
      <div className="mt-6">
        <SignUpForm />
      </div>
      <p className="mt-6 text-sm text-graphite-700">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-accent-700 hover:underline">
          Sign in
        </Link>
      </p>
    </Card>
  );
}
