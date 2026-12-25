import { describe, expect, it } from "vitest";
import { actions, can } from "@/server/tenancy/permissions";
import { CAPABILITIES, validateCapabilityRegistry, type CapabilityDef } from "@/server/modules/capabilities";
import { buildPackSet, inheritanceChain, parsePack, resolveTemplate, TemplateError, toSnapshot, type TemplatePackInput } from "@/server/modules/template-pack";
import { builtInPacks, resolveBuiltIn, selectableTemplateIds } from "@/server/modules/template-packs";
import { planChange, type LiveState } from "@/server/modules/template-plan";
import { EMPTY_SNAPSHOT } from "@/server/modules/template-types";
import { DEFAULT_CATEGORIES } from "@/server/modules/store-template";

const pack = (o: Partial<TemplatePackInput> & { id: string }): TemplatePackInput => ({
  version: 1,
  kind: "base",
  extends: null,
  name: o.id,
  description: "test pack",
  onboarding: { headline: "h", summary: "s" },
  ...o,
});

describe("capability registry", () => {
  it("is internally consistent", () => {
    expect(validateCapabilityRegistry()).toEqual([]);
  });
  it("only core available capabilities default on; planned ones never do", () => {
    for (const c of CAPABILITIES) if (c.status === "planned") expect(c.defaultEnabled).toBe(false);
  });
  it("flags the apparel features that are not built as planned", () => {
    for (const k of ["exchange_first_returns", "back_in_stock_alerts", "pre_orders", "size_colour_matrix", "online_payments", "shipping_carriers", "message_sending"]) {
      expect(CAPABILITIES.find((c) => c.key === k)?.status).toBe("planned");
    }
  });
  it("lists the selling features that are built as available, and on in every store", () => {
    for (const k of ["orders", "returns", "shipping_zones", "coupons", "media_upload"]) {
      expect(CAPABILITIES.find((c) => c.key === k), k).toMatchObject({ status: "available", defaultEnabled: true });
    }
    expect(CAPABILITIES.find((c) => c.key === "size_chart")).toMatchObject({ status: "available", defaultEnabled: false });
  });
  it("detects bad registries", () => {
    const bad: CapabilityDef[] = [
      { key: "a", name: "A", description: "", layer: "core", defaultEnabled: false, dependencies: ["b"], status: "available" },
      { key: "b", name: "B", description: "", layer: "core", defaultEnabled: false, dependencies: ["nope"], status: "planned" },
      { key: "c", name: "C", description: "", layer: "industry", defaultEnabled: true, dependencies: [], status: "planned" },
    ];
    const errs = validateCapabilityRegistry(bad).join("|");
    expect(errs).toContain("cannot depend on planned b");
    expect(errs).toContain("unknown dependency nope");
    expect(errs).toContain("only available core capabilities may be enabled by default");
  });
});

describe("pack format", () => {
  it("rejects shipping fees and tax rates inside a pack", () => {
    expect(() => parsePack(pack({ id: "x", commerceSettings: { taxRateBp: 1800 } as never }))).toThrow(TemplateError);
    expect(() => parsePack(pack({ id: "x", commerceSettings: { shippingFlatMinor: 5000 } as never }))).toThrow(TemplateError);
  });
  it("rejects unknown capabilities, duplicate keys, bad layering fields", () => {
    expect(() => parsePack(pack({ id: "x", capabilities: { enable: ["warp_drive"], disable: [] } }))).toThrow(/unknown capability/);
    expect(() => parsePack(pack({ id: "x", categories: [{ slug: "a", name: "A" }, { slug: "a", name: "B" }] }))).toThrow(/duplicate category/);
    expect(() => parsePack(pack({ id: "x", kind: "industry", extends: null }))).toThrow(/must extend/);
    expect(() => parsePack(pack({ id: "x", kind: "base", extends: "y" }))).toThrow(/cannot extend/);
    expect(() => parsePack(pack({ id: "X!" }))).toThrow(TemplateError);
    expect(() => parsePack(pack({ id: "x", attributes: [{ key: "fit", label: "Fit", type: "select", required: false }] }))).toThrow(/needs options/);
    expect(() => parsePack(pack({ id: "x", optionAxes: [{ key: "size", label: "Size", values: [], freeText: false }] }))).toThrow(/needs values/);
  });
  it("rejects unknown fields (strict)", () => {
    expect(() => parsePack({ ...pack({ id: "x" }), surprise: true })).toThrow(TemplateError);
  });
  it("rejects duplicate pack ids", () => {
    expect(() => buildPackSet([pack({ id: "x" }), pack({ id: "x" })])).toThrow(/Duplicate/);
  });
});

describe("inheritance resolver", () => {
  const base = pack({ id: "b" });
  const arch = pack({ id: "a", kind: "archetype", extends: "b" });
  const ind = pack({ id: "i", kind: "industry", extends: "a" });

  it("rejects unknown references and unknown templates", () => {
    expect(() => inheritanceChain(buildPackSet([ind, base]), "i")).toThrow(/extends unknown template a/);
    expect(() => inheritanceChain(buildPackSet([base]), "zzz")).toThrow(/Unknown template/);
  });
  it("rejects cycles", () => {
    const x = pack({ id: "x", kind: "archetype", extends: "y" });
    const y = pack({ id: "y", kind: "archetype", extends: "x" });
    expect(() => inheritanceChain(buildPackSet([x, y]), "x")).toThrow(/cycle/);
    const self = pack({ id: "s", kind: "archetype", extends: "s" });
    expect(() => inheritanceChain(buildPackSet([self]), "s")).toThrow(/cycle/);
  });
  it("rejects wrong layering and a chain not rooted in a base", () => {
    const badInd = pack({ id: "i2", kind: "industry", extends: "i" });
    expect(() => inheritanceChain(buildPackSet([base, arch, ind, badInd]), "i2")).toThrow(/cannot extend/);
    const orphanArch = pack({ id: "o", kind: "archetype", extends: "oo" });
    const orphanRoot = pack({ id: "oo", kind: "industry", extends: "o" });
    expect(() => inheritanceChain(buildPackSet([orphanArch, orphanRoot]), "o")).toThrow(TemplateError);
  });
  it("rejects unmet capability dependencies", () => {
    const p = pack({ id: "i", kind: "industry", extends: "b", capabilities: { enable: ["exchange_first_returns"], disable: [] } });
    expect(() => resolveTemplate(buildPackSet([base, p]), "i")).toThrow(/needs (returns|variant_options)/);
    const q = pack({ id: "q", kind: "industry", extends: "b", capabilities: { enable: [], disable: ["catalogue"] } });
    expect(() => resolveTemplate(buildPackSet([base, q]), "q")).toThrow(/unmet capability dependencies/);
  });
  it("merges child over parent by key, keeps parent position, and is deterministic", () => {
    const b2 = pack({ id: "b", categories: [{ slug: "one", name: "One" }, { slug: "two", name: "Two" }], catalogueSuggestions: { k: 1, j: 2 } });
    const i2 = pack({ id: "i", kind: "industry", extends: "b", categories: [{ slug: "one", name: "Uno" }, { slug: "three", name: "Three" }], catalogueSuggestions: { k: 9 } });
    const set = buildPackSet([b2, i2]);
    const r1 = resolveTemplate(set, "i");
    expect(r1.categories).toEqual([{ slug: "one", name: "Uno" }, { slug: "two", name: "Two" }, { slug: "three", name: "Three" }]);
    expect(r1.catalogueSuggestions).toEqual({ k: 9, j: 2 });
    expect(JSON.stringify(resolveTemplate(set, "i"))).toBe(JSON.stringify(r1));
    expect(r1.lineage.map((l) => l.id)).toEqual(["b", "i"]);
  });
});

describe("built-in packs", () => {
  it("all validate and resolve", () => {
    for (const id of builtInPacks().keys()) expect(() => resolveBuiltIn(id)).not.toThrow();
    expect(selectableTemplateIds()).toEqual(["apparel-fashion"]);
  });
  it("base categories match what provisioning creates", () => {
    expect(resolveBuiltIn("base").categories).toEqual(DEFAULT_CATEGORIES.map((c) => ({ slug: c.slug, name: c.name })));
  });
  it("apparel: size x colour axes, attributes, India suggestion only, no money values", () => {
    const t = resolveBuiltIn("apparel-fashion");
    expect(t.lineage.map((l) => l.id)).toEqual(["base", "variant-led-retail", "apparel-fashion"]);
    expect(t.optionAxes.find((a) => a.key === "size")?.values).toEqual(["S", "M", "L", "XL", "XXL"]);
    const colour = t.optionAxes.find((a) => a.key === "colour")!;
    expect(colour.freeText).toBe(true);
    expect(t.attributes.map((a) => a.key)).toEqual(expect.arrayContaining(["fabric", "care", "fit"]));
    expect(t.suggestions).toMatchObject({ country: "IN", currency: "INR" });
    expect(Object.keys(t.commerceSettings)).toEqual(["taxInclusive"]);
    expect(JSON.stringify(t)).not.toMatch(/taxRate|shippingFlat|GST \d/i);
  });
  it("apparel never presents unbuilt capabilities as working", () => {
    const t = resolveBuiltIn("apparel-fashion");
    expect(t.plannedCapabilities).toEqual(expect.arrayContaining(["exchange_first_returns", "back_in_stock_alerts", "pre_orders"]));
    for (const k of t.capabilities) expect(CAPABILITIES.find((c) => c.key === k)?.status).toBe("available");
    expect(t.capabilities).not.toContain("pre_orders");
  });
});

describe("permission template.manage", () => {
  it("owner/admin/manager only", () => {
    expect(actions).toContain("template.manage");
    for (const r of ["owner", "admin", "manager"] as const) expect(can(r, "template.manage")).toBe(true);
    for (const r of ["staff", "analyst"] as const) expect(can(r, "template.manage")).toBe(false);
  });
});

describe("planChange (pure)", () => {
  const baseSnap = toSnapshot(resolveBuiltIn("base"));
  const apparel = toSnapshot(resolveBuiltIn("apparel-fashion"));
  const live = (over: Partial<LiveState> = {}): LiveState => ({
    capabilities: new Map(baseSnap.capabilities.map((k) => [k, { enabled: true, source: "template" as const }])),
    categories: new Map(baseSnap.categories.map((c, i) => [c.slug, { id: `id${i}`, name: c.name, archived: false, productCount: 0 }])),
    commerce: { taxInclusive: false, merchantEdited: false },
    ...over,
  });

  it("additive adds only what is missing and keeps merchant values", () => {
    const l = live({ commerce: { taxInclusive: false, merchantEdited: false } });
    const plan = planChange(baseSnap, apparel, l, "additive");
    expect(plan.hasChanges).toBe(true);
    expect(plan.writes.categoriesCreate.map((c) => c.slug)).toEqual(["women", "men", "kids", "ethnic-wear", "accessories"]);
    expect(plan.writes.settings).toEqual({ taxInclusive: true });
    expect(plan.diff.items.filter((i) => i.area === "planned_capability").length).toBeGreaterThan(0);
    // The base categories already exist: not re-added.
    expect(plan.writes.categoriesCreate.map((c) => c.slug)).not.toContain("sale");
    expect(plan.snapshot.templateId).toBe("apparel-fashion");
  });
  it("keeps a display setting the merchant edited (additive) and replaces it only in override", () => {
    const edited = live({ commerce: { taxInclusive: false, merchantEdited: true } });
    const add = planChange(baseSnap, apparel, edited, "additive");
    expect(add.writes.settings).toEqual({});
    expect(add.diff.items.find((i) => i.key === "taxInclusive")?.action).toBe("keep");
    expect(add.snapshot.commerceSettings.taxInclusive).toBeUndefined();
    const over = planChange(baseSnap, apparel, edited, "override");
    expect(over.writes.settings).toEqual({ taxInclusive: true });
    // Untouched settings take the suggestion; one already equal is left alone.
    expect(planChange(baseSnap, apparel, live(), "additive").writes.settings).toEqual({ taxInclusive: true });
    expect(planChange(baseSnap, apparel, live({ commerce: { taxInclusive: true, merchantEdited: true } }), "additive").writes.settings).toEqual({});
  });
  it("never lists shipping or tax rate fields", () => {
    const plan = planChange(EMPTY_SNAPSHOT, apparel, live(), "override");
    for (const i of plan.diff.items) expect(i.key).not.toMatch(/tax(Rate|Bp)|shipping/i);
  });
  it("keeps archived categories and reports them", () => {
    const l = live();
    (l.categories as Map<string, { id: string; name: string; archived: boolean; productCount: number }>).set("men", { id: "m", name: "Men", archived: true, productCount: 0 });
    const plan = planChange(baseSnap, apparel, l, "additive");
    expect(plan.writes.categoriesCreate.map((c) => c.slug)).not.toContain("men");
    expect(plan.diff.items.find((i) => i.key === "men")?.action).toBe("keep");
  });
  it("rollback archives only unchanged, unused categories and keeps the rest", () => {
    const afterApply = planChange(baseSnap, apparel, live(), "additive").snapshot;
    const cats = new Map(afterApply.categories.map((c, i) => [c.slug, { id: `c${i}`, name: c.name, archived: false, productCount: 0 }]));
    cats.set("men", { id: "men", name: "Men", archived: false, productCount: 3 });
    cats.set("kids", { id: "kids", name: "Children", archived: false, productCount: 0 });
    const plan = planChange(afterApply, baseSnap, live({ categories: cats, commerce: { taxInclusive: true, merchantEdited: false } }), "rollback");
    const archived = plan.writes.categoriesArchive.map((a) => a.slug).sort();
    expect(archived).toEqual(["accessories", "ethnic-wear", "women"]);
    expect(plan.diff.items.find((i) => i.key === "men")?.action).toBe("keep");
    expect(plan.diff.items.find((i) => i.key === "kids")?.action).toBe("keep");
    expect(plan.writes.settings).toEqual({ taxInclusive: false });
  });
  it("rollback leaves a setting the merchant changed after the version", () => {
    const afterApply = planChange(baseSnap, apparel, live(), "additive").snapshot;
    const plan = planChange(afterApply, baseSnap, live({ commerce: { taxInclusive: true, merchantEdited: true } }), "rollback");
    expect(plan.writes.settings).toEqual({});
    expect(plan.diff.items.find((i) => i.key === "taxInclusive")?.action).toBe("keep");
  });
});
