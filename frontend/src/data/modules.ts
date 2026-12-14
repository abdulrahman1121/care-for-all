import { lazy, type ComponentType, type LazyExoticComponent } from "react";

/*
  The three kinds of care organization. These exact strings are also stored in Firestore and
  checked by firestore.rules, so changing one here means changing it there.
*/
export const careTypes = ["childcare", "senior-care", "disability-support"] as const;
export type CareType = (typeof careTypes)[number];

export function isCareType(value: unknown): value is CareType {
  return typeof value === "string" && (careTypes as readonly string[]).includes(value);
}

interface ModuleDef {
  /** The same module can use different words for different kinds of care. */
  label: Record<CareType, string>;
  /** Loaded only when someone opens the module, so it does not weigh down the rest of the app. */
  Page: LazyExoticComponent<ComponentType>;
}

/*
  Every module that exists in the code. An organization stores only the ids of the modules it has
  turned on (keep this list in sync with the allowed ids in firestore.rules).
*/
export const moduleRegistry = {
  overview: {
    label: { childcare: "Overview", "senior-care": "Overview", "disability-support": "Overview" },
    Page: lazy(() => import("../modules/Overview.tsx")),
  },
  people: {
    label: { childcare: "Children", "senior-care": "Residents", "disability-support": "Participants" },
    Page: lazy(() => import("../modules/People.tsx")),
  },
  logs: {
    label: { childcare: "Daily log", "senior-care": "Daily log", "disability-support": "Daily log" },
    Page: lazy(() => import("../modules/DailyLog.tsx")),
  },
  insights: {
    label: { childcare: "Patterns", "senior-care": "Patterns", "disability-support": "Patterns" },
    Page: lazy(() => import("../modules/Patterns.tsx")),
  },
  checkin: {
    label: { childcare: "Check-in", "senior-care": "Check-in", "disability-support": "Check-in" },
    Page: lazy(() => import("../modules/CheckIn.tsx")),
  },
} satisfies Record<string, ModuleDef>;

export type ModuleId = keyof typeof moduleRegistry;

export function isModuleId(value: unknown): value is ModuleId {
  // hasOwn, not "in": the text "constructor" or "toString" must not count as a module.
  return typeof value === "string" && Object.hasOwn(moduleRegistry, value);
}

/** What a new organization of each kind starts with. */
export const defaultModules: Record<CareType, ModuleId[]> = {
  childcare: ["overview", "people", "checkin", "logs", "insights"],
  "senior-care": ["overview", "people", "checkin", "logs", "insights"],
  "disability-support": ["overview", "people", "checkin", "logs", "insights"],
};

/*
  Modules every organization gets even if its stored list does not include them. Organizations cannot be edited
  after they are created (the rules forbid it), so an organization made before a module existed would never see it.
  Adding the id here shows it to everyone without a data migration. When owners can switch modules on and off,
  this list is the thing to replace.
*/
export const coreModules: readonly ModuleId[] = ["checkin", "logs", "insights"];

/*
  Turns whatever is stored in the database into the modules we can really show.
  Unknown ids (a typo, or a module this version of the code does not have) are dropped instead of
  crashing the app, and duplicates are removed.
*/
export function enabledModules(stored: unknown): ModuleId[] {
  if (!Array.isArray(stored)) return [];
  return [...new Set(stored.filter(isModuleId))];
}
