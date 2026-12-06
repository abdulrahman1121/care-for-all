import { collection, doc, serverTimestamp, writeBatch, type Firestore } from "firebase/firestore";
import { ORG_NAME_MAX } from "../auth/AuthContext.tsx";
import { defaultModules, isCareType } from "../data/modules.ts";

function appError(code: string): Error {
  return Object.assign(new Error(code), { code });
}

// Without this, a write made while offline waits forever, so the form would look stuck.
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer!: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(appError("app/timeout")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/*
  Registers an organization and makes `uid` its owner. Three documents are written in ONE batch,
  so either all three are saved or none are (nobody ends up owning an organization that is missing,
  or with no owner). Returns the new organization's id.
*/
export async function registerOrganization(
  db: Firestore,
  uid: string,
  input: { name: string; type: string },
  timeoutMs = 15000,
): Promise<string> {
  const name = input.name.trim();
  if (name.length === 0 || name.length > ORG_NAME_MAX) throw appError("app/invalid-org-name");
  if (!isCareType(input.type)) throw appError("app/invalid-care-type");

  const orgRef = doc(collection(db, "organizations")); // the id is made here, before anything is sent
  const batch = writeBatch(db);
  batch.set(orgRef, {
    name,
    type: input.type,
    modules: defaultModules[input.type],
    ownerUid: uid,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(orgRef, "members", uid), { role: "owner", createdAt: serverTimestamp() });
  batch.set(doc(db, "users", uid), { orgId: orgRef.id, updatedAt: serverTimestamp() }, { merge: true });

  await withTimeout(batch.commit(), timeoutMs);
  return orgRef.id;
}
