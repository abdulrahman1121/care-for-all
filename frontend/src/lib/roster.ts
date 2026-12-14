import { serverTimestamp, type FieldValue } from "firebase/firestore";

/*
  The roster is a minimal copy of each person for shared tablets: first name, the first letter of the last name,
  and whether they are archived. It never holds a birth date or contact details.
  The shape and the "initial" rule must stay in sync with the roster block and isInitialOf() in firestore.rules.
*/
export interface RosterEntry {
  firstName: string;
  lastInitial: string;
  archived: boolean;
  updatedAt: FieldValue;
}

/*
  The first CHARACTER of the last name. Array.from walks whole characters, so a character outside the basic plane
  (rare CJK, emoji) stays in one piece instead of being cut into two halves. The rules accept exactly this.
*/
export function lastInitialOf(lastName: string): string {
  return Array.from(lastName.trim())[0] ?? "";
}

export function rosterEntryOf(names: { firstName: string; lastName: string }, archived: boolean): RosterEntry {
  return { firstName: names.firstName, lastInitial: lastInitialOf(names.lastName), archived, updatedAt: serverTimestamp() };
}

/** One entry of the roster as a shared tablet sees it. */
export interface RosterPerson {
  id: string;
  firstName: string;
  lastInitial: string;
  archived: boolean;
}

/*
  Turns a stored roster document into a RosterPerson, or null if it is damaged. The tablet shows only
  names, so a record with a missing or wrong-typed field is skipped (and counted by the caller) rather than shown half-empty.
*/
export function parseRosterPerson(id: string, data: Record<string, unknown>): RosterPerson | null {
  const { firstName, lastInitial, archived } = data;
  if (typeof firstName !== "string" || firstName.trim() === "") return null;
  if (typeof lastInitial !== "string") return null;
  if (typeof archived !== "boolean") return null;
  return { id, firstName, lastInitial, archived };
}
