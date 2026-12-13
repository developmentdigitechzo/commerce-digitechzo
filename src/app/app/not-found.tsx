import Link from "next/link";

export default function AppNotFound() {
  return (
    <div className="mx-auto max-w-lg rounded-xl border border-graphite-200 bg-white p-6">
      <h1 className="text-lg font-semibold text-graphite-900">Not found</h1>
      <p className="mt-2 text-sm text-graphite-600">This page or store does not exist, or you do not have access to it.</p>
      <Link href="/app/stores" className="mt-4 inline-block text-sm font-medium text-accent-700 underline">
        Back to stores
      </Link>
    </div>
  );
}
