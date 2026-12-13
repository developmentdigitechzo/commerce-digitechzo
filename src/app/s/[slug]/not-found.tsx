/** Deliberately generic: a missing, unpublished-mode or unknown store looks identical and reveals nothing. */
export default function StorefrontNotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-graphite-50 px-6 text-center">
      <div>
        <h1 className="text-xl font-semibold text-graphite-900">Page not found</h1>
        <p className="mt-2 text-sm text-graphite-700">This page does not exist.</p>
      </div>
    </main>
  );
}
