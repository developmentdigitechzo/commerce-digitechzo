import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { devMailInboxEnabled } from "@/server/email/provider";
import { kickEmailOutbox, latestDevMail } from "@/server/modules/email-outbox";

export const dynamic = "force-dynamic";

/**
 * Developer inbox: the newest message the FAKE email provider accepted for an address, so a developer or a browser test can open
 * the link inside it. Answers 404 (as if it did not exist) unless the fake provider is active AND we are not in production
 * (in production it also needs ALLOW_FAKE_EMAIL=true and ALLOW_DEV_MAIL_INBOX=true, which only demo and browser-test servers set).
 * GET /api/dev/mail/latest?to=<address>[&template=<id>]
 */
export async function GET(req: NextRequest) {
  if (!devMailInboxEnabled()) return new NextResponse("Not found", { status: 404 });
  const to = req.nextUrl.searchParams.get("to") ?? "";
  if (!to || to.length > 254) return NextResponse.json({ error: "to is required" }, { status: 400 });
  const template = req.nextUrl.searchParams.get("template") ?? undefined;
  const db = await getDb();
  await kickEmailOutbox(db);
  const mail = await latestDevMail(db, to, template && template.length <= 60 ? template : undefined);
  if (!mail) return NextResponse.json({ error: "no message" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(
    { id: mail.id, template: mail.templateId, status: mail.status, createdAt: mail.createdAt, preview: mail.preview },
    { headers: { "Cache-Control": "no-store" } },
  );
}
