/**
 * ACTION REGISTRY — the single list of everything the assistant can do.
 *
 * EXTENSION POINT: to give the assistant a new capability, add one file next to this one that exports an
 * `ActionModule` (see docs/ASSISTANT.md, "How to add an action") and add it to `MODULES` below. Nothing
 * else needs to change: the orchestrator, the model tool list, permission checks, confirmation cards,
 * audit rows and the help text are all driven from this list.
 *
 * Not registered yet (their modules exist but have no assistant file): team invites, dashboard analytics.
 */
import { z } from "zod";
import type { ActionModule, AnyAction, ToolSpec } from "../types";
import { blogActions } from "./blog";
import { brandActions } from "./brand";
import { catalogueActions } from "./catalogue";
import { designActions } from "./design";
import { domainActions } from "./domains";
import { navigationActions } from "./navigation";
import { opsActions } from "./ops";
import { ordersActions } from "./orders";
import { seoActions } from "./seo";
import { settingsActions } from "./settings";
import { storefrontActions } from "./storefront";
import { storeActions } from "./stores";
import { wooActions } from "./woocommerce";

const MODULES: ActionModule[] = [ordersActions, catalogueActions, brandActions, storefrontActions, seoActions, settingsActions, storeActions, domainActions, designActions, wooActions, blogActions, opsActions];

export class ActionRegistry {
  private readonly byName = new Map<string, AnyAction>();
  constructor(modules: ActionModule[]) {
    for (const m of [...modules, navigationActions(() => this.list())]) {
      for (const a of m.actions) {
        if (!/^[a-z][a-z_]*(\.[a-z_]+)?$/.test(a.name)) throw new Error(`Invalid assistant action name: ${a.name}`);
        if (this.byName.has(a.name)) throw new Error(`Duplicate assistant action: ${a.name}`);
        if (a.risk === "destructive" && !a.preview) throw new Error(`Destructive action ${a.name} needs a preview (confirmation card).`);
        if (a.confirm && !a.preview) throw new Error(`Action ${a.name} asks for confirmation but has no preview.`);
        this.byName.set(a.name, a);
      }
    }
  }
  get(name: string): AnyAction | undefined {
    return this.byName.get(name);
  }
  list(): AnyAction[] {
    return [...this.byName.values()];
  }
  /** Tool list for a model. Names use "__" instead of "." because some providers refuse dots. */
  toolSpecs(): ToolSpec[] {
    return this.list().map((a) => {
      const schema = z.toJSONSchema(a.input, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
      delete schema.$schema;
      return { name: toToolName(a.name), description: `${a.description}${a.risk === "destructive" || a.confirm ? " (The merchant is asked to confirm before it runs.)" : ""}`, parameters: schema };
    });
  }
}

export const toToolName = (action: string) => action.replace(".", "__");
export const fromToolName = (tool: string) => tool.replace("__", ".");

let cached: ActionRegistry | undefined;
export function getRegistry(): ActionRegistry {
  cached ??= new ActionRegistry(MODULES);
  return cached;
}
