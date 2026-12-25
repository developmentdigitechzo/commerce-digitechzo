/**
 * Pure planner: given the current configuration, the target configuration and the store's live state,
 * decide exactly what a template apply or a rollback would write, and describe it as a diff.
 *
 * Rules (the founder's "never overwrite merchant edits silently"):
 *  - additive (default): only missing items are added. Anything the merchant already has or changed is kept
 *    and listed as "kept" with the reason.
 *  - override (explicit choice): replaces attribute / option axis / catalogue suggestion definitions and
 *    capability or setting values with the template's. Categories are never renamed or restored.
 *  - rollback: restores the target snapshot. A display setting is only reverted if the merchant has not edited
 *    the commerce settings since the last configuration change; edited values are kept. Categories are archived only when
 *    unchanged and without products.
 * Shipping fees and tax rates are never touched by any mode.
 */
import { getCapability, sortCapabilityKeys } from "./capabilities";

const capName = (k: string) => getCapability(k)?.name ?? k;
import type {
  ApplyMode,
  AttributeDef,
  CategoryDef,
  CatalogueSuggestionValue,
  CommerceSuggestions,
  ConfigArea,
  ConfigDiff,
  DiffItem,
  OptionAxis,
  RecipeRef,
  StoreConfigSnapshot,
} from "./template-types";

export interface LiveCapability {
  enabled: boolean;
  source: "template" | "merchant";
}
export interface LiveCategory {
  id: string;
  name: string;
  archived: boolean;
  productCount: number;
}
export interface LiveState {
  capabilities: ReadonlyMap<string, LiveCapability>;
  categories: ReadonlyMap<string, LiveCategory>;
  /** merchantEdited: the settings row was changed after the last configuration change (or after creation if none). */
  commerce: { taxInclusive: boolean; merchantEdited: boolean };
}

export interface PlannedWrites {
  capabilities: { key: string; enabled: boolean }[];
  categoriesCreate: CategoryDef[];
  categoriesArchive: { id: string; slug: string }[];
  settings: { taxInclusive?: boolean };
}

export interface ChangePlan {
  diff: ConfigDiff;
  snapshot: StoreConfigSnapshot;
  writes: PlannedWrites;
  /** True when applying would record something new. */
  hasChanges: boolean;
}

const COMMERCE_DEFAULTS = { taxInclusive: false } as const;
const SETTING_LABELS: Record<string, string> = { taxInclusive: "Show prices tax-inclusive" };
const yesNo = (v: boolean) => (v ? "Yes" : "No");
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

interface KeyedResult<T> {
  items: DiffItem[];
  result: T[];
  unchanged: number;
}

function planKeyed<T>(
  area: ConfigArea,
  mode: ApplyMode,
  cur: T[],
  tgt: T[],
  k: (x: T) => string,
  label: (x: T) => string,
  show: (x: T) => string,
): KeyedResult<T> {
  const items: DiffItem[] = [];
  const curMap = new Map(cur.map((x) => [k(x), x]));
  const tgtMap = new Map(tgt.map((x) => [k(x), x]));
  let unchanged = 0;
  const result: T[] = mode === "rollback" ? [] : [...cur];
  const pos = new Map(result.map((x, i) => [k(x), i]));

  for (const t of tgt) {
    const key = k(t);
    const c = curMap.get(key);
    if (!c) {
      items.push({ area, key, label: label(t), action: "add", to: show(t) });
      if (mode === "rollback") result.push(t);
      else {
        pos.set(key, result.length);
        result.push(t);
      }
    } else if (same(c, t)) {
      unchanged++;
      if (mode === "rollback") result.push(t);
    } else if (mode === "additive") {
      items.push({ area, key, label: label(t), action: "keep", from: show(c), to: show(t), reason: "Already defined here; your version is kept." });
    } else {
      items.push({ area, key, label: label(t), action: "change", from: show(c), to: show(t) });
      if (mode === "rollback") result.push(t);
      else result[pos.get(key)!] = t;
    }
  }
  if (mode === "rollback") {
    for (const c of cur) {
      if (!tgtMap.has(k(c))) items.push({ area, key: k(c), label: label(c), action: "remove", from: show(c), reason: "Not part of the version you are restoring." });
    }
  } else {
    unchanged += cur.filter((c) => !tgtMap.has(k(c))).length;
  }
  return { items, result, unchanged };
}

export function planChange(
  current: StoreConfigSnapshot,
  target: StoreConfigSnapshot,
  live: LiveState,
  mode: ApplyMode,
): ChangePlan {
  const items: DiffItem[] = [];
  let unchanged = 0;
  const writes: PlannedWrites = { capabilities: [], categoriesCreate: [], categoriesArchive: [], settings: {} };

  /* ---- capabilities (available ones only; planned are recorded, never enabled) ---- */
  const wanted = new Set(target.capabilities);
  for (const key of sortCapabilityKeys(wanted)) {
    const row = live.capabilities.get(key);
    if (!row) {
      items.push({ area: "capability", key, label: capName(key), action: "add", to: "Enabled" });
      writes.capabilities.push({ key, enabled: true });
    } else if (row.enabled) unchanged++;
    else if (row.source === "template" || mode !== "additive") {
      items.push({ area: "capability", key, label: capName(key), action: "change", from: "Off", to: "Enabled" });
      writes.capabilities.push({ key, enabled: true });
    } else {
      items.push({ area: "capability", key, label: capName(key), action: "keep", from: "Off", to: "Enabled", reason: "You turned this off; it stays off." });
    }
  }
  if (mode === "rollback") {
    for (const [key, row] of live.capabilities) {
      if (!row.enabled || wanted.has(key)) continue;
      // Default core capabilities are part of every store: an older version that predates one must not claim to switch it off.
      if (getCapability(key)?.defaultEnabled) continue;
      if (row.source === "template") {
        items.push({ area: "capability", key, label: capName(key), action: "remove", from: "Enabled", to: "Off", reason: "Not part of the version you are restoring." });
        writes.capabilities.push({ key, enabled: false });
      } else items.push({ area: "capability", key, label: capName(key), action: "keep", from: "Enabled", reason: "You enabled this yourself; it stays on." });
    }
  }
  const finalEnabled = new Set<string>([...live.capabilities].filter(([, r]) => r.enabled).map(([k]) => k));
  for (const w of writes.capabilities) w.enabled ? finalEnabled.add(w.key) : finalEnabled.delete(w.key);

  /* ---- planned capabilities: recorded only ---- */
  const planned = planKeyed<string>(
    "planned_capability",
    mode,
    current.plannedCapabilities,
    target.plannedCapabilities,
    (x) => x,
    capName,
    () => "Planned, not built yet",
  );
  items.push(...planned.items);
  unchanged += planned.unchanged;

  /* ---- definitions ---- */
  const attrs = planKeyed<AttributeDef>("attribute", mode, current.attributes, target.attributes, (a) => a.key, (a) => a.label, (a) => `${a.type}${a.options ? ` (${a.options.join(", ")})` : ""}`);
  const axes = planKeyed<OptionAxis>("option_axis", mode, current.optionAxes, target.optionAxes, (a) => a.key, (a) => a.label, (a) => (a.freeText && a.values.length === 0 ? "free text" : a.values.join(", ") + (a.freeText ? " + free text" : "")));
  const toList = (r: Record<string, CatalogueSuggestionValue>) => Object.entries(r).map(([key, value]) => ({ key, value }));
  const sugg = planKeyed("catalogue_suggestion", mode, toList(current.catalogueSuggestions), toList(target.catalogueSuggestions), (x) => x.key, (x) => x.key, (x) => String(x.value));
  const recipes = planKeyed<RecipeRef>("automation_recipe", mode, current.automationRecipes, target.automationRecipes, (r) => r.key, (r) => r.title, () => "Suggestion only, not activated");
  for (const r of [attrs, axes, sugg, recipes]) {
    items.push(...r.items);
    unchanged += r.unchanged;
  }

  /* ---- categories (live rows decide) ---- */
  const tgtSlugs = new Map(target.categories.map((c) => [c.slug, c]));
  const curSlugs = new Map(current.categories.map((c) => [c.slug, c]));
  for (const c of target.categories) {
    const row = live.categories.get(c.slug);
    if (!row) {
      items.push({ area: "category", key: c.slug, label: c.name, action: "add", to: "Create category" });
      writes.categoriesCreate.push(c);
    } else if (row.archived) {
      items.push({ area: "category", key: c.slug, label: c.name, action: "keep", reason: "A category with this address exists but is archived; it stays archived." });
    } else unchanged++;
  }
  if (mode === "rollback") {
    for (const c of current.categories) {
      if (tgtSlugs.has(c.slug)) continue;
      const row = live.categories.get(c.slug);
      if (!row || row.archived) {
        unchanged++;
      } else if (row.name !== c.name) {
        items.push({ area: "category", key: c.slug, label: row.name, action: "keep", reason: "You renamed this category; it stays." });
      } else if (row.productCount > 0) {
        items.push({ area: "category", key: c.slug, label: row.name, action: "keep", reason: `${row.productCount} product${row.productCount === 1 ? " uses" : "s use"} this category; it stays.` });
      } else {
        items.push({ area: "category", key: c.slug, label: row.name, action: "remove", from: "Active", to: "Archived", reason: "Not part of the version you are restoring." });
        writes.categoriesArchive.push({ id: row.id, slug: c.slug });
      }
    }
  }
  const archivedNow = new Set(writes.categoriesArchive.map((a) => a.slug));
  const categories: CategoryDef[] =
    mode === "rollback"
      ? [...target.categories, ...current.categories.filter((c) => !tgtSlugs.has(c.slug) && !archivedNow.has(c.slug))]
      : [...current.categories, ...target.categories.filter((c) => !curSlugs.has(c.slug))];

  /* ---- commerce settings (display preferences only) ---- */
  const commerceOut: CommerceSuggestions = {};
  const fields = ["taxInclusive"] as const;
  const editedReason = "You have changed your commerce settings since the last configuration change; your value stays.";
  for (const f of fields) {
    const lv = live.commerce[f];
    const dv = COMMERCE_DEFAULTS[f];
    const cv = current.commerceSettings[f];
    const tv = target.commerceSettings[f];
    const label = SETTING_LABELS[f]!;
    if (mode === "rollback") {
      if (cv === undefined && tv === undefined) continue;
      const desired = tv ?? dv;
      if (lv === desired) {
        if (tv !== undefined) commerceOut[f] = tv;
        unchanged++;
      } else if (!live.commerce.merchantEdited) {
        items.push({ area: "commerce_setting", key: f, label, action: "change", from: yesNo(lv), to: yesNo(desired) });
        writes.settings[f] = desired;
        if (tv !== undefined) commerceOut[f] = tv;
      } else {
        items.push({ area: "commerce_setting", key: f, label, action: "keep", from: yesNo(lv), to: yesNo(desired), reason: editedReason });
      }
    } else {
      if (tv === undefined) {
        if (cv !== undefined) commerceOut[f] = cv;
        continue;
      }
      if (lv === tv) {
        commerceOut[f] = tv;
        unchanged++;
      } else if (mode === "override" || !live.commerce.merchantEdited) {
        items.push({ area: "commerce_setting", key: f, label, action: "change", from: yesNo(lv), to: yesNo(tv) });
        writes.settings[f] = tv;
        commerceOut[f] = tv;
      } else {
        items.push({ area: "commerce_setting", key: f, label, action: "keep", from: yesNo(lv), to: yesNo(tv), reason: editedReason });
        if (cv !== undefined) commerceOut[f] = cv;
      }
    }
  }

  const snapshot: StoreConfigSnapshot = {
    schema: 1,
    templateId: target.templateId,
    templateVersion: target.templateVersion,
    lineage: target.lineage,
    capabilities: sortCapabilityKeys(finalEnabled),
    plannedCapabilities: planned.result,
    attributes: attrs.result,
    optionAxes: axes.result,
    categories,
    commerceSettings: commerceOut,
    catalogueSuggestions: Object.fromEntries(sugg.result.map((x) => [x.key, x.value])),
    automationRecipes: recipes.result,
  };

  const notes: string[] = [];
  if (mode === "additive") notes.push("Only missing items are added. Anything you already have or have changed is kept.");
  if (mode === "override") notes.push("Override is on: definitions, capability switches and display settings listed as “change” replace your current values. Categories are never renamed or restored.");
  if (mode === "rollback") notes.push("This restores an earlier configuration as a new version. Values you changed since then stay as you left them, and categories that have products are not archived.");
  notes.push("Shipping fees and tax rates are never changed by a template; they stay at the values you set.");
  if (target.plannedCapabilities.length > 0) notes.push("Capabilities marked Planned are not built yet. They are recorded for the roadmap and do nothing today.");
  notes.push("Nothing is sent, published or switched on by this change.");

  const diff: ConfigDiff = { mode, items, unchanged, notes };
  const identityChanged = current.templateId !== target.templateId || current.templateVersion !== target.templateVersion;
  const hasChanges = items.some((i) => i.action !== "keep") || identityChanged;
  return { diff, snapshot, writes, hasChanges };
}

export function diffCounts(diff: ConfigDiff) {
  const n = (a: DiffItem["action"]) => diff.items.filter((i) => i.action === a).length;
  return { added: n("add"), changed: n("change"), removed: n("remove"), kept: n("keep"), unchanged: diff.unchanged };
}
