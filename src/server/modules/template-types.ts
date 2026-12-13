/** Plain types shared by the template pack format, the resolver, the DB schema and the UI. No runtime code. */

export type AttributeType = "text" | "select" | "multiselect" | "number" | "boolean";

export interface AttributeDef {
  key: string;
  label: string;
  type: AttributeType;
  /** Allowed values for select / multiselect. */
  options?: string[];
  required: boolean;
  /** Free-text hint shown to the merchant, e.g. "Cotton, Linen". */
  help?: string;
}

export interface OptionAxis {
  key: string;
  label: string;
  /** Suggested values. Empty with freeText = the merchant types any value. */
  values: string[];
  freeText: boolean;
}

export interface CategoryDef {
  slug: string;
  name: string;
}

export interface RecipeRef {
  key: string;
  title: string;
  description: string;
}

/** Suggestions only. The schema forbids shipping fees and tax rates on purpose: those stay 0 until the merchant sets them. */
export interface CommerceSuggestions {
  taxInclusive?: boolean;
}

export type CatalogueSuggestionValue = string | number | boolean;

export interface OnboardingCopy {
  headline: string;
  summary: string;
  steps: string[];
}

/** The effective configuration recorded with every version. */
export interface StoreConfigSnapshot {
  schema: 1;
  templateId: string;
  templateVersion: number;
  /** base -> archetype -> industry, as applied. */
  lineage: { id: string; version: number }[];
  /** Capabilities with status "available" that are enabled. */
  capabilities: string[];
  /** Capabilities the template wants that are NOT built yet. Never treated as working. */
  plannedCapabilities: string[];
  attributes: AttributeDef[];
  optionAxes: OptionAxis[];
  categories: CategoryDef[];
  commerceSettings: CommerceSuggestions;
  catalogueSuggestions: Record<string, CatalogueSuggestionValue>;
  automationRecipes: RecipeRef[];
}

export type ConfigArea = "capability" | "planned_capability" | "attribute" | "option_axis" | "category" | "commerce_setting" | "catalogue_suggestion" | "automation_recipe";
export type ConfigAction = "add" | "change" | "remove" | "keep";
export type ApplyMode = "additive" | "override" | "rollback";

export interface DiffItem {
  area: ConfigArea;
  key: string;
  label: string;
  action: ConfigAction;
  from?: string;
  to?: string;
  /** Why a value was kept or removed. */
  reason?: string;
}

export interface ConfigDiff {
  mode: ApplyMode;
  items: DiffItem[];
  /** Items identical in both states (counted, not listed). */
  unchanged: number;
  /** Plain-language statements about what this change will and will not do. */
  notes: string[];
}

/** What is stored with a version (same as ConfigDiff). */
export type ConfigDiffStored = ConfigDiff;

export const EMPTY_SNAPSHOT: StoreConfigSnapshot = {
  schema: 1,
  templateId: "none",
  templateVersion: 0,
  lineage: [],
  capabilities: [],
  plannedCapabilities: [],
  attributes: [],
  optionAxes: [],
  categories: [],
  commerceSettings: {},
  catalogueSuggestions: {},
  automationRecipes: [],
};
