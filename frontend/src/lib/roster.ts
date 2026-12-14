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
