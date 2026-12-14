import { readFileSync } from "node:fs";
// emulators:exec sets FIRESTORE_EMULATOR_HOST (host:port); fall back to the repo default.
const [EMU_HOST, EMU_PORT_TEXT] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
const EMU_PORT = Number(EMU_PORT_TEXT);
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, deleteDoc, updateDoc, writeBatch, serverTimestamp, collection, getDocs } from "firebase/firestore";

const rulesFile = process.env.RULES ?? new URL("../../firestore.rules", import.meta.url);
const onlyLegacy = process.env.LEGACY_ONLY === "1";
const env = await initializeTestEnvironment({
  projectId: "demo-rules",
  firestore: { rules: readFileSync(rulesFile, "utf8"), host: EMU_HOST, port: EMU_PORT },
});

let pass = 0, fail = 0;
async function t(name, fn) {
  await env.clearFirestore();
  try { await fn(); pass++; console.log("ok   ", name); }
  catch (e) { fail++; console.log("FAIL ", name, "-", String(e.message).split("\n")[0]); }
}
const as = (uid) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();
const ts = () => serverTimestamp();

// A valid registration batch for `uid`, which tests tweak one field at a time.
function registration(db, uid, orgId, over = {}) {
  const org = { name: "Little Stars", type: "childcare", modules: ["overview", "people"], ownerUid: uid, createdAt: ts(), ...(over.org ?? {}) };
  const member = { role: "owner", createdAt: ts(), ...(over.member ?? {}) };
  const user = { orgId, updatedAt: ts(), ...(over.user ?? {}) };
  const b = writeBatch(db);
  if (!over.skipOrg) b.set(doc(db, "organizations", orgId), org);
  if (!over.skipMember) b.set(doc(db, "organizations", orgId, "members", over.memberUid ?? uid), member);
  if (!over.skipUser) b.set(doc(db, "users", uid), user, { merge: true });
  return b;
}

// ---------- legacy users/{uid} behaviour (the 16 cases the live site relies on) ----------
await t("L1 own user doc create with orgName", () => assertSucceeds(setDoc(doc(as("a"), "users/a"), { orgName: "X", updatedAt: ts() })));
await t("L2 read own", async () => { await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), "users/a"), { orgName: "X" })); await assertSucceeds(getDoc(doc(as("a"), "users/a"))); });
await t("L3 read someone else's", async () => { await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), "users/a"), { orgName: "X" })); await assertFails(getDoc(doc(as("b"), "users/a"))); });
await t("L4 unauthenticated read", async () => { await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), "users/a"), { orgName: "X" })); await assertFails(getDoc(doc(anon(), "users/a"))); });
await t("L5 write someone else's", () => assertFails(setDoc(doc(as("b"), "users/a"), { orgName: "X", updatedAt: ts() })));
await t("L6 unauthenticated write", () => assertFails(setDoc(doc(anon(), "users/a"), { orgName: "X", updatedAt: ts() })));
await t("L7 empty orgName", () => assertFails(setDoc(doc(as("a"), "users/a"), { orgName: "", updatedAt: ts() })));
await t("L8 81-char orgName", () => assertFails(setDoc(doc(as("a"), "users/a"), { orgName: "x".repeat(81), updatedAt: ts() })));
await t("L9 80-char orgName ok", () => assertSucceeds(setDoc(doc(as("a"), "users/a"), { orgName: "x".repeat(80), updatedAt: ts() })));
await t("L10 non-string orgName", () => assertFails(setDoc(doc(as("a"), "users/a"), { orgName: 5, updatedAt: ts() })));
await t("L11 extra field", () => assertFails(setDoc(doc(as("a"), "users/a"), { orgName: "X", admin: true, updatedAt: ts() })));
await t("L12 client-chosen updatedAt", () => assertFails(setDoc(doc(as("a"), "users/a"), { orgName: "X", updatedAt: new Date() })));
await t("L13 missing updatedAt", () => assertFails(setDoc(doc(as("a"), "users/a"), { orgName: "X" })));
await t("L14 delete own", async () => { await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), "users/a"), { orgName: "X" })); await assertFails(deleteDoc(doc(as("a"), "users/a"))); });
await t("L15 other collection read", () => assertFails(getDoc(doc(as("a"), "secrets/x"))));
await t("L16 other collection write", () => assertFails(setDoc(doc(as("a"), "secrets/x"), { v: 1 })));
await t("L17 update own orgName (merge)", async () => { await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), "users/a"), { orgName: "X" })); await assertSucceeds(setDoc(doc(as("a"), "users/a"), { orgName: "Y", updatedAt: ts() }, { merge: true })); });

if (!onlyLegacy) {
  // ---------- registration: the happy path ----------
  await t("R1 valid registration batch", () => assertSucceeds(registration(as("a"), "a", "o1").commit()));
  await t("R2 each type accepted", async () => { for (const [i, ty] of ["childcare", "senior-care", "disability-support"].entries()) { await env.clearFirestore(); await assertSucceeds(registration(as("u" + i), "u" + i, "o" + i, { org: { type: ty } }).commit()); } });
  await t("R3 registration with legacy orgName kept (merge)", async () => { await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), "users/a"), { orgName: "Old" })); await assertSucceeds(registration(as("a"), "a", "o1").commit()); });
  await t("R4 member can read own org and own membership", async () => { await registration(as("a"), "a", "o1").commit(); await assertSucceeds(getDoc(doc(as("a"), "organizations/o1"))); await assertSucceeds(getDoc(doc(as("a"), "organizations/o1/members/a"))); });

  // ---------- registration: attacks and bad input ----------
  await t("A1 ownerUid is somebody else", () => assertFails(registration(as("a"), "a", "o1", { org: { ownerUid: "b" } }).commit()));
  await t("A2 org without membership", () => assertFails(registration(as("a"), "a", "o1", { skipMember: true }).commit()));
  await t("A3 org without users/orgId", () => assertFails(registration(as("a"), "a", "o1", { skipUser: true }).commit()));
  await t("A4 membership role is admin", () => assertFails(registration(as("a"), "a", "o1", { member: { role: "admin" } }).commit()));
  await t("A5 membership for someone else's uid", () => assertFails(registration(as("a"), "a", "o1", { memberUid: "b" }).commit()));
  await t("A6 extra field on org", () => assertFails(registration(as("a"), "a", "o1", { org: { plan: "gold" } }).commit()));
  await t("A7 extra field on membership", () => assertFails(registration(as("a"), "a", "o1", { member: { extra: 1 } }).commit()));
  await t("A8 bad type", () => assertFails(registration(as("a"), "a", "o1", { org: { type: "bank" } }).commit()));
  await t("A9 empty name", () => assertFails(registration(as("a"), "a", "o1", { org: { name: "" } }).commit()));
  await t("A10 81-char name", () => assertFails(registration(as("a"), "a", "o1", { org: { name: "x".repeat(81) } }).commit()));
  await t("A11 unknown module id", () => assertFails(registration(as("a"), "a", "o1", { org: { modules: ["overview", "billing"] } }).commit()));
  await t("A12 empty modules", () => assertFails(registration(as("a"), "a", "o1", { org: { modules: [] } }).commit()));
  await t("A13 modules not a list", () => assertFails(registration(as("a"), "a", "o1", { org: { modules: "overview" } }).commit()));
  await t("A14 client-chosen createdAt", () => assertFails(registration(as("a"), "a", "o1", { org: { createdAt: new Date() } }).commit()));
  await t("A15 unauthenticated registration", () => assertFails(registration(anon(), "a", "o1").commit()));
  await t("A16 users/orgId points at a different org", () => assertFails(registration(as("a"), "a", "o1", { user: { orgId: "other" } }).commit()));
  await t("A17 join someone else's existing org as owner", async () => { await registration(as("a"), "a", "o1").commit(); const fb = as("b"); const b = writeBatch(fb); b.set(doc(fb, "organizations/o1/members/b"), { role: "owner", createdAt: ts() }); await assertFails(b.commit()); });
  await t("A18 point my profile at someone else's org", async () => { await registration(as("a"), "a", "o1").commit(); await assertFails(setDoc(doc(as("b"), "users/b"), { orgId: "o1", updatedAt: ts() })); });
  await t("A19 overwrite an existing org", async () => { await registration(as("a"), "a", "o1").commit(); await assertFails(registration(as("b"), "b", "o1").commit()); });
  await t("A20 second org for same person", async () => { await registration(as("a"), "a", "o1").commit(); await assertFails(registration(as("a"), "a", "o2").commit()); });
  await t("A21 change my orgId later", async () => { await registration(as("a"), "a", "o1").commit(); await registration(as("c"), "c", "o2").commit(); await assertFails(setDoc(doc(as("a"), "users/a"), { orgId: "o2", updatedAt: ts() }, { merge: true })); });
  await t("A22 orgId on profile for a nonexistent org", () => assertFails(setDoc(doc(as("a"), "users/a"), { orgId: "ghost", updatedAt: ts() })));

  // ---------- reading and changing afterwards ----------
  await t("D1 non-member cannot read org", async () => { await registration(as("a"), "a", "o1").commit(); await assertFails(getDoc(doc(as("b"), "organizations/o1"))); });
  await t("D2 unauthenticated cannot read org", async () => { await registration(as("a"), "a", "o1").commit(); await assertFails(getDoc(doc(anon(), "organizations/o1"))); });
  await t("D3 cannot list organizations", async () => { await registration(as("a"), "a", "o1").commit(); await assertFails(getDocs(collection(as("a"), "organizations"))); });
  await t("D4 non-member cannot read others' membership", async () => { await registration(as("a"), "a", "o1").commit(); await assertFails(getDoc(doc(as("b"), "organizations/o1/members/a"))); });
  await t("D5 owner cannot update org (yet)", async () => { await registration(as("a"), "a", "o1").commit(); await assertFails(updateDoc(doc(as("a"), "organizations/o1"), { name: "New" })); });
  await t("D6 owner cannot delete org", async () => { await registration(as("a"), "a", "o1").commit(); await assertFails(deleteDoc(doc(as("a"), "organizations/o1"))); });
  await t("D7 owner cannot change own role", async () => { await registration(as("a"), "a", "o1").commit(); await assertFails(updateDoc(doc(as("a"), "organizations/o1/members/a"), { role: "owner" })); });
  await t("D8 owner cannot delete membership", async () => { await registration(as("a"), "a", "o1").commit(); await assertFails(deleteDoc(doc(as("a"), "organizations/o1/members/a"))); });
  await t("D9 legacy profile save still works after registering", async () => { await registration(as("a"), "a", "o1").commit(); await assertSucceeds(setDoc(doc(as("a"), "users/a"), { orgName: "Renamed", updatedAt: ts() }, { merge: true })); });
}

console.log(`\n${pass} passed, ${fail} failed`);
await env.cleanup();
process.exit(fail ? 1 : 0);
