import { describe, expect, it } from "vitest";
import { connectCustomStoreSchema } from "@/server/modules/integrations";
import { connectWooSchema } from "@/server/modules/woocommerce";

const keys = { consumerKey: `ck_${"a".repeat(40)}`, consumerSecret: `cs_${"b".repeat(40)}` };

describe("website address typed by a merchant", () => {
  it("never throws: a typo is a field error", () => {
    for (const bad of ["", "shop", "my shop.com", "https://", "http://", "://x", "ftp://shop.example.com", "javascript:alert(1)", "http://shop.example.com"]) {
      const custom = connectCustomStoreSchema.safeParse({ name: "My Site", websiteUrl: bad });
      expect(custom.success, bad).toBe(false);
      expect(custom.error!.issues.map((i) => i.path[0]), bad).toEqual(["websiteUrl"]);
      const woo = connectWooSchema.safeParse({ name: "My Site", siteUrl: bad, ...keys });
      expect(woo.success, bad).toBe(false);
      expect(woo.error!.issues.map((i) => i.path[0]), bad).toEqual(["siteUrl"]);
    }
  });
  it("adds https:// when only the name was typed", () => {
    expect(connectCustomStoreSchema.parse({ name: "My Site", websiteUrl: " www.shop.com " }).websiteUrl).toBe("https://www.shop.com");
    expect(connectWooSchema.parse({ name: "My Site", siteUrl: "shop.example.com/store", ...keys }).siteUrl).toBe("https://shop.example.com/store");
  });
});
