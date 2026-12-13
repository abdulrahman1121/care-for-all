import { collection, deleteField, doc, serverTimestamp, setDoc, updateDoc, type Firestore } from "firebase/firestore";
import { withTimeout } from "./timeout.ts";
import type { PersonDetails } from "./person.ts";

const peopleOf = (db: Firestore, orgId: string) => collection(db, "organizations", orgId, "people");

/*
  Makes an id for a new person BEFORE anything is sent. The form makes it once when it opens and reuses it on
  every retry, so pressing Save twice can never create two people: both tries aim at the same document.
*/
export function newPersonId(db: Firestore, orgId: string): string {
  return doc(peopleOf(db, orgId)).id;
}

export async function addPerson(
  db: Firestore,
  orgId: string,
  personId: string,
  details: PersonDetails,
  timeoutMs = 15000,
): Promise<void> {
  const ref = doc(peopleOf(db, orgId), personId);
  await withTimeout(
    setDoc(ref, { ...details, archived: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }),
    timeoutMs,
  );
}

/* Saves edited details. An email that was removed must be deleted from the document, not left behind. */
export async function updatePerson(
  db: Firestore,
  orgId: string,
  personId: string,
  details: PersonDetails,
  timeoutMs = 15000,
): Promise<void> {
  const ref = doc(peopleOf(db, orgId), personId);
  await withTimeout(
    updateDoc(ref, { ...details, contactEmail: details.contactEmail ?? deleteField(), updatedAt: serverTimestamp() }),
    timeoutMs,
  );
}

/* Archiving hides a person from the list without deleting anything, and restoring reverses it. */
export async function setPersonArchived(
  db: Firestore,
  orgId: string,
  personId: string,
  archived: boolean,
  timeoutMs = 15000,
): Promise<void> {
  const ref = doc(peopleOf(db, orgId), personId);
  await withTimeout(updateDoc(ref, { archived, updatedAt: serverTimestamp() }), timeoutMs);
}