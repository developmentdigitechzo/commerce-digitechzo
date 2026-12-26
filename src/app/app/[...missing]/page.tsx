import { notFound } from "next/navigation";

/** Unknown /app address: keep the signed-in merchant inside the app (app/not-found.tsx) instead of the public 404. */
export default function MissingAppPage() {
  notFound();
}
