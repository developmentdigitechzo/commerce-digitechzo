import Link from "@/components/link";
import { redirect } from "next/navigation";
import { getSession } from "@/server/auth/session";
import { Alert, Card } from "@/components/ui";
import { parseNext, parseStartPath, startDestination, withStartPath } from "@/lib/start-path";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reason?: string; path?: string | string[]; next?: string | string[] }> }) {
  const { reason, path: rawPath, next: rawNext } = await searchParams;
  const path = parseStartPath(rawPath);
  const next = parseNext(rawNext);
  const session = await getSession();
  if (session?.context) redirect(next ?? startDestination(path, "/app"));
  return (
    <Card className="p-6 sm:p-8">
      <h1 className="text-title-lg text-navy-900">Sign in</h1>
      <p className="mt-1 text-sm text-graphite-600">Welcome back. Sign in to your workspace.</p>
      {reason === "no-workspace" && session && (
        <div className="mt-4">
          <Alert tone="warning">Your access to this workspace has ended. Contact the workspace owner.</Alert>
        </div>
      )}
      {reason === "password-reset" && (
        <div className="mt-4">
          <Alert tone="success">Your password was changed and you were signed out everywhere. Sign in with the new password.</Alert>
        </div>
      )}
      <div className="mt-6">
        <LoginForm path={path} next={next} />
      </div>
      <p className="mt-4 text-center text-sm">
        <Link href="/forgot-password" className="inline-flex min-h-11 items-center font-medium text-accent-700 hover:underline">
          Forgot your password?
        </Link>
      </p>
      <p className="mt-4 border-t border-graphite-200 pt-5 text-center text-sm text-graphite-600">
        New to DigiTechzo Commerce?{" "}
        <Link href={withStartPath("/signup", path)} className="font-medium text-accent-700 hover:underline">
          Create an account
        </Link>
      </p>
    </Card>
  );
}
