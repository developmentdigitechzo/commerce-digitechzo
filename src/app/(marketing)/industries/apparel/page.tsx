import { MarketingPage } from "@/components/marketing/marketing-page";
import { pageMetadata } from "@/components/marketing/metadata";
import { industriesApparel as content } from "@/content/marketing";

export const metadata = pageMetadata(content.meta);

export default function Page() {
  return <MarketingPage content={content} />;
}
