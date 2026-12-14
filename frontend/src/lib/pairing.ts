import { collection, deleteDoc, doc, getDoc, serverTimestamp, setDoc, writeBatch, type Firestore } from "firebase/firestore";
import { appError, withTimeout } from "./timeout.ts";

/*
  Pairing a shared tablet with an organization.

  1. The tablet signs in anonymously and writes pairingCodes/{code} saying "this code belongs to me" (its uid).
  2. It shows the code on screen. An owner types the code into the app, which writes kiosks/{tabletUid}
     (organization, name) and deletes the code, in ONE batch.
  3. The tablet watches kiosks/{its uid}; when the document appears it is paired and starts reading the roster.
  Revoking = the owner deletes kiosks/{tabletUid}. The firestore.rules enforce every step.
*/

// 32 characters, no 0/O or 1/I that look alike. Must match the pattern in firestore.rules.
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 8;
export const TABLET_NAME_MAX = 40; // keep in sync with firestore.rules
const SAVE_TIMEOUT_MS = 15_000;

/*
  A random code from the browser's cryptographic generator. 256 is a multiple of 32, so taking each random byte
  modulo 32 picks every character with exactly the same probability (no bias towards some characters).
  8 characters x 5 bits = 40 bits, and a code lives only 15 minutes.
*/
export function makePairingCode(random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array = (b) => crypto.getRandomValues(b)): string {
  const bytes = random(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
}

/** What the person typed -> the code as stored: upper case, spaces and dashes removed ("abcd-2345" works). */
export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, "");
}

export function isValidCode(code: string): boolean {
  return code.length === CODE_LENGTH && [...code].every((character) => CODE_ALPHABET.includes(character));
}

/** How a code is shown on the tablet: two groups of four, easy to read out loud. */
export function formatCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

function codeOf(error: unknown): string {
  return typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : "";
}

/*
  The tablet asks for a code. If the code is already taken the database refuses the write (a code can only be
  created, never overwritten), so we simply try another one. Any other failure (offline, timeout) is reported.
*/
export async function requestPairingCode(db: Firestore, tabletUid: string, attempts = 5, generate: () => string = makePairingCode): Promise<string> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const code = generate();
    try {
      await withTimeout(setDoc(doc(db, "pairingCodes", code), { kioskUid: tabletUid, createdAt: serverTimestamp() }), 10_000);
      return code;
    } catch (error: unknown) {
      if (codeOf(error) !== "permission-denied") throw error;
    }
  }
  throw appError("app/pairing-failed");
}

/*
  The owner approves a tablet by its code. Failure design:
  - a malformed code is rejected before any request;
  - a code that is not there (typo, already used and deleted) says so;
  - an expired code, or a code consumed a moment ago by someone else, is refused by the rules: "expired or already used";
  - a write that cannot be confirmed within 15 seconds says "we couldn't confirm" (it may still go through when the connection returns).
*/
export async function approveTablet(db: Firestore, ownerUid: string, orgId: string, rawCode: string, rawName: string): Promise<void> {
  const code = normalizeCode(rawCode);
  if (!isValidCode(code)) throw appError("app/invalid-code");
  const name = rawName.trim();
  if (name.length < 1 || name.length > TABLET_NAME_MAX) throw appError("app/invalid-tablet-name");

  const codeRef = doc(db, "pairingCodes", code);
  const found = await withTimeout(getDoc(codeRef), SAVE_TIMEOUT_MS);
  const tabletUid: unknown = found.exists() ? found.data().kioskUid : undefined;
  if (typeof tabletUid !== "string" || tabletUid === "") throw appError("app/code-not-found");

  const batch = writeBatch(db);
  batch.set(doc(collection(db, "kiosks"), tabletUid), { orgId, name, code, createdAt: serverTimestamp(), createdBy: ownerUid });
  batch.delete(codeRef);
  try {
    await withTimeout(batch.commit(), SAVE_TIMEOUT_MS);
  } catch (error: unknown) {
    // The rules refuse expired codes, codes of another tablet, and people who are not the owner; the person cannot tell which.
    if (codeOf(error) === "permission-denied") throw appError("app/code-refused");
    throw error;
  }
}

export async function revokeTablet(db: Firestore, tabletUid: string): Promise<void> {
  await withTimeout(deleteDoc(doc(db, "kiosks", tabletUid)), SAVE_TIMEOUT_MS);
}

export interface Tablet {
  id: string;
  name: string;
  pairedAt: Date | null;
  pending: boolean;
}

/** A stored kiosk document -> a Tablet, or null if it is damaged. */
export function parseTablet(id: string, data: Record<string, unknown>, pending: boolean): Tablet | null {
  if (typeof data.name !== "string" || data.name === "") return null;
  const createdAt = data.createdAt;
  const pairedAt = typeof createdAt === "object" && createdAt !== null && "toDate" in createdAt && typeof createdAt.toDate === "function" ? (createdAt.toDate() as Date) : null;
  return { id, name: data.name, pairedAt, pending };
}
