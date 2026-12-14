import { collection, deleteField, doc, serverTimestamp, writeBatch, type Firestore } from "firebase/firestore";
import { withTimeout } from "./timeout.ts";
import type { Person, PersonDetails } from "./person.ts";
import { rosterEntryOf } from "./roster.ts";

const peopleOf = (db: Firestore, orgId: string) => collection(db, "organizations", orgId, "people");
const rosterOf = (db: Firestore, orgId: string) => collection(db, "organizations", orgId, "roster");

/*
  Makes an id for a new person BEFORE anything is sent. The form makes it once when it opens and reuses it on
  every retry, so pressing Save twice can never create two people: both tries aim at the same document.
*/
export function newPersonId(db: Firestore, orgId: string): string {
  return doc(peopleOf(db, orgId)).id;
}

/*
  Every save below writes the person AND the person's roster entry in ONE batch: both commit or neither does.
  The roster entry has the same id as the person. The security rules refuse a person write that arrives
  without a matching roster entry, so the two can never drift apart.
*/
export async function addPerson(
  db: Firestore,
  orgId: string,
  personId: string,
  details: PersonDetails,
  timeoutMs = 15000,
): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(peopleOf(db, orgId), personId), { ...details, archived: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  batch.set(doc(rosterOf(db, orgId), personId), rosterEntryOf(details, false));
  await withTimeout(batch.commit(), timeoutMs);
}

/* Saves edited details. An email that was removed must be deleted from the document, not left behind. */
export async function updatePerson(
  db: Firestore,
  orgId: string,
  person: Pick<Person, "id" | "archived">,
  details: PersonDetails,
  timeoutMs = 15000,
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(peopleOf(db, orgId), person.id), { ...details, contactEmail: details.contactEmail ?? deleteField(), updatedAt: serverTimestamp() });
  batch.set(doc(rosterOf(db, orgId), person.id), rosterEntryOf(details, person.archived));
  await withTimeout(batch.commit(), timeoutMs);
}

/* Archiving hides a person from the list without deleting anything, and restoring reverses it. */
export async function setPersonArchived(
  db: Firestore,
  orgId: string,
  person: Pick<Person, "id" | "firstName" | "lastName">,
  archived: boolean,
  timeoutMs = 15000,
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(peopleOf(db, orgId), person.id), { archived, updatedAt: serverTimestamp() });
  batch.set(doc(rosterOf(db, orgId), person.id), rosterEntryOf(person, archived));
  await withTimeout(batch.commit(), timeoutMs);
}
