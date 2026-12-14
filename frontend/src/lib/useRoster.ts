import { useEffect, useState } from "react";
import { collection, onSnapshot, type Firestore } from "firebase/firestore";
import { authErrorMessage } from "./authErrors.ts";
import { parseRosterPerson, type RosterPerson } from "./roster.ts";

export interface RosterState {
  /** Active (not archived) people, sorted by first name then last initial. */
  people: RosterPerson[];
  skipped: number;
  status: "loading" | "ready" | "error";
  error: string;
}

/*
  Follows the organization's roster live. Used by the shared tablet and by the owner's Check-in page.
  Damaged records are skipped and counted, never shown half-empty, never a crash.
*/
export function useRoster(db: Firestore | undefined, orgId: string | undefined): RosterState {
  const [state, setState] = useState<RosterState>({ people: [], skipped: 0, status: "loading", error: "" });

  useEffect(() => {
    if (!db || !orgId) return;
    setState((current) => ({ ...current, status: "loading" }));
    return onSnapshot(
      collection(db, "organizations", orgId, "roster"),
      (snapshot) => {
        const next: RosterPerson[] = [];
        let skipped = 0;
        for (const document of snapshot.docs) {
          const person = parseRosterPerson(document.id, document.data());
          if (person) next.push(person);
          else skipped += 1;
        }
        next.sort((a, b) => a.firstName.localeCompare(b.firstName, undefined, { sensitivity: "base" }) || a.lastInitial.localeCompare(b.lastInitial));
        setState({ people: next.filter((person) => !person.archived), skipped, status: "ready", error: "" });
      },
      (error) => setState({ people: [], skipped: 0, status: "error", error: authErrorMessage(error) }),
    );
  }, [db, orgId]);

  return state;
}
