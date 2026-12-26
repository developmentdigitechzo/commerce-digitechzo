import Link from "@/components/link";
import { redirect } from "next/navigation";
import { getSession } from "@/server/auth/session";
import { Card } from "@/components/ui";
import { parseStartPath, startDestination, withStartPath } from "@/lib/start-path";
import { SignUpForm } from "./signup-form";

export const metadata = { title: "Create your account" };

const intro = {
  any: "Set up your workspace. You can create a store or connect an existing one next.",
  create: "Set up your workspace. Next, you create your new store.",
  connect: "Set up your workspace. Next, you connect your existing store.",
} as const;

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ path?: string | string[] }> }) {
  const path = parseStartPath((await searchParams).path);
  if ((await getSession())?.context) redirect(startDestination(path, "/app"));
  return (
    <Card className="p-6 sm:p-8">
      <h1 className="text-title-lg text-navy-900">Create your account</h1>
      <p className="mt-1 text-sm text-graphite-600">{intro[path ?? "any"]}</p>
      <div className="mt-6">
        <SignUpForm path={path} />
      </div>
      <p className="mt-6 border-t border-graphite-200 pt-5 text-center text-sm text-graphite-600">
        Already have an account?{" "}
        <Link href={withStartPath("/login", path)} className="font-medium text-accent-700 hover:underline">
          Sign in
        </Link>
      </p>
    </Card>
  );
}
