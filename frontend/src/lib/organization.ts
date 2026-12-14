import { coreModules, enabledModules, isCareType, type CareType, type ModuleId } from "../data/modules.ts";

export interface Organization {
  id: string;
  name: string;
  type: CareType;
  /** Only modules this version of the code knows about (see enabledModules). */
  modules: ModuleId[];
}

/*
  Turns the data stored in an organization document into an Organization we can trust, or null if it is
  not one (missing document, no name, a care type we don't know). The database is outside our control,
  so we check instead of assuming; the caller shows a "we couldn't open your organization" state for null.
*/
export function parseOrganization(id: string, data: Record<string, unknown> | undefined): Organization | null {
  if (!data) return null;
  const { name, type, modules } = data;
  if (typeof name !== "string" || name.length === 0 || !isCareType(type)) return null;
  return { id, name, type, modules: [...new Set([...enabledModules(modules), ...coreModules])] };
}
