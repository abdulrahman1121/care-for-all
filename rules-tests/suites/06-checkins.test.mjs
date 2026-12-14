// Rules for check-in events.
import { readFileSync } from "node:fs";
const [EMU_HOST, EMU_PORT_TEXT] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
const EMU_PORT = Number(EMU_PORT_TEXT);
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, deleteDoc, updateDoc, serverTimestamp, collection, getDocs, query, where, Timestamp } from "firebase/firestore";

const env = await initializeTestEnvironment({
  projectId: "demo-rules",
  firestore: { rules: readFileSync(process.env.RULES ?? new URL("../../firestore.rules", import.meta.url), "utf8"), host: EMU_HOST, port: EMU_PORT },
});
let pass = 0, fail = 0; const failures = [];
const ts = () => serverTimestamp();
const as = (uid) => env.authenticatedContext(uid).firestore();
const anon = (uid) => env.authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } }).firestore();
const signedOut = () => env.unauthenticatedContext().firestore();
const minutes = (n) => Timestamp.fromMillis(Date.now() + n * 60_000);

async function t(name, fn) {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    for (const [org, owner] of [["o1", "a"], ["o2", "c"]]) {
      await setDoc(doc(d, "organizations", org), { name: "Org " + org, type: "childcare", modules: ["overview", "people"], ownerUid: owner, createdAt: new Date() });
      await setDoc(doc(d, "organizations", org, "members", owner), { role: "owner", createdAt: new Date() });
    }
    await setDoc(doc(d, "organizations/o1/members/m"), { role: "member", createdAt: new Date() });
    await setDoc(doc(d, "organizations/o1/roster/p1"), { firstName: "Ada", lastInitial: "L", archived: false, updatedAt: new Date() });
    await setDoc(doc(d, "organizations/o1/roster/p2"), { firstName: "Zed", lastInitial: "Q", archived: true, updatedAt: new Date() });
    await setDoc(doc(d, "organizations/o2/roster/q1"), { firstName: "Bob", lastInitial: "K", archived: false, updatedAt: new Date() });
    await setDoc(doc(d, "kiosks/k1"), { orgId: "o1", name: "Front", code: "ABCD2345", createdAt: new Date(), createdBy: "a" });
    await setDoc(doc(d, "kiosks/k9"), { orgId: "o2", name: "Other", code: "WXYZ6789", createdAt: new Date(), createdBy: "c" });
  });
  try { await fn(); pass++; console.log("ok   ", name); }
  catch (e) { fail++; failures.push(name); console.log("FAIL ", name, "-", String(e.message).split("\n")[0]); }
}
const E = (uid, over = {}) => ({ personId: "p1", kind: "in", kioskId: uid, at: ts(), clientAt: Timestamp.now(), ...over });
const ev = (db, id = "e1", org = "o1") => doc(db, "organizations", org, "checkins", id);
const seedEvent = (id = "e1", over = {}) => env.withSecurityRulesDisabled((ctx) => setDoc(ev(ctx.firestore(), id), { personId: "p1", kind: "in", kioskId: "k1", at: new Date(), clientAt: new Date(), ...over }));

// ---------- who may write ----------
await t("C1 a paired tablet checks someone in", () => assertSucceeds(setDoc(ev(anon("k1")), E("k1"))));
await t("C2 ...and out", () => assertSucceeds(setDoc(ev(anon("k1")), E("k1", { kind: "out" }))));
await t("C3 the owner can record a check-in from the app (recorded as themselves)", () => assertSucceeds(setDoc(ev(as("a")), E("a"))));
await t("C4 a plain member cannot (only the owner and paired tablets)", () => assertFails(setDoc(ev(as("m")), E("m"))));
await t("C5 an unpaired tablet cannot", () => assertFails(setDoc(ev(anon("k2")), E("k2"))));
await t("C6 a tablet paired to ANOTHER organization cannot write here", () => assertFails(setDoc(ev(anon("k9")), E("k9"))));
await t("C7 the owner of another organization cannot", () => assertFails(setDoc(ev(as("c")), E("c"))));
await t("C8 signed out cannot", () => assertFails(setDoc(ev(signedOut()), E("x"))));
await t("C9 a tablet that was removed (revoked) can no longer write", async () => {
  await assertSucceeds(setDoc(ev(anon("k1"), "e1"), E("k1")));
  await env.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), "kiosks/k1")));
  await assertFails(setDoc(ev(anon("k1"), "e2"), E("k1")));
});

// ---------- the shape of an event ----------
await t("C10 kioskId must be the writer itself (no pretending to be another tablet)", async () => {
  await assertFails(setDoc(ev(anon("k1")), E("k1", { kioskId: "k2" })));
  await assertFails(setDoc(ev(as("a")), E("a", { kioskId: "k1" })));
});
await t("C11 kind must be in or out", async () => {
  for (const kind of ["IN", "present", "", 1, null]) await assertFails(setDoc(ev(anon("k1")), E("k1", { kind })));
});
await t("C12 at must be the server's time, not the tablet's clock", async () => {
  await assertFails(setDoc(ev(anon("k1")), E("k1", { at: new Date() })));
  await assertFails(setDoc(ev(anon("k1")), E("k1", { at: Timestamp.now() })));
});
await t("C13 clientAt: now fine, 3 days ago fine (offline), 13 days ago fine; 20 days ago, 10 minutes in the future, text refused; the server time itself is fine", async () => {
  await assertSucceeds(setDoc(ev(anon("k1"), "ea"), E("k1", { clientAt: minutes(-3 * 24 * 60) })));
  await assertSucceeds(setDoc(ev(anon("k1"), "eb"), E("k1", { clientAt: minutes(-13 * 24 * 60) })));
  await assertSucceeds(setDoc(ev(anon("k1"), "ec"), E("k1", { clientAt: minutes(4) })));
  await assertFails(setDoc(ev(anon("k1"), "ed"), E("k1", { clientAt: minutes(-20 * 24 * 60) })));
  await assertFails(setDoc(ev(anon("k1"), "ee"), E("k1", { clientAt: minutes(10) })));
  await assertFails(setDoc(ev(anon("k1"), "ef"), E("k1", { clientAt: "yesterday" })));
  await assertSucceeds(setDoc(ev(anon("k1"), "eg"), E("k1", { clientAt: serverTimestamp() }))); // equal to the server time: in bounds, harmless
});
await t("C14 extra or missing fields refused", async () => {
  await assertFails(setDoc(ev(anon("k1")), { ...E("k1"), note: "late" }));
  for (const k of ["personId", "kind", "kioskId", "at", "clientAt"]) { const { [k]: _, ...rest } = E("k1"); await assertFails(setDoc(ev(anon("k1"), "e" + k), rest)); }
});
await t("C15 only active roster people: unknown, archived, other organization's, and path tricks are refused", async () => {
  await assertFails(setDoc(ev(anon("k1")), E("k1", { personId: "ghost" })));
  await assertFails(setDoc(ev(anon("k1")), E("k1", { personId: "p2" }))); // archived
  await assertFails(setDoc(ev(anon("k1")), E("k1", { personId: "q1" }))); // belongs to o2
  for (const personId of ["p1/../p1", "../roster/p1", "p1/x", "", " p1", 5, null, "p".repeat(129)]) await assertFails(setDoc(ev(anon("k1"), "ex"), E("k1", { personId })));
});
await t("C15b path injection: a personId that points at a document DEEPER than the roster is refused", async () => {
  // A document that exists at organizations/o1/roster/p1/a/b (not a roster entry!) must not let someone be "checked in".
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "organizations/o1/roster/p1/a/b"), { archived: false }));
  await assertFails(setDoc(ev(anon("k1"), "inj"), E("k1", { personId: "p1/a/b" })));
});
await t("C16 event ids: 64 plain characters fine; 65, slashes and spaces refused", async () => {
  await assertSucceeds(setDoc(ev(anon("k1"), "A".repeat(64)), E("k1")));
  await assertFails(setDoc(ev(anon("k1"), "A".repeat(65)), E("k1")));
  await assertFails(setDoc(ev(anon("k1"), "a b"), E("k1")));
  await assertFails(setDoc(ev(anon("k1"), "a.b"), E("k1")));
});

// ---------- immutability and retries ----------
await t("C17 an event can never be changed or deleted, by anyone", async () => {
  await seedEvent();
  for (const db of [anon("k1"), as("a"), as("m"), as("c"), signedOut()]) {
    await assertFails(updateDoc(ev(db), { kind: "out" }));
    await assertFails(deleteDoc(ev(db)));
    await assertFails(setDoc(ev(db), E("k1", { kind: "out" })));
  }
});
await t("C18 a retry with the same event id after success is refused (so it can never record twice)", async () => {
  await assertSucceeds(setDoc(ev(anon("k1"), "same"), E("k1")));
  await assertFails(setDoc(ev(anon("k1"), "same"), E("k1")));
  const n = (await getDocs(collection(as("a"), "organizations/o1/checkins"))).size;
  if (n !== 1) throw new Error("expected exactly one event, found " + n);
});

// ---------- who may read ----------
await t("C19 members and paired tablets read events (get and list); outsiders do not", async () => {
  await seedEvent();
  await assertSucceeds(getDoc(ev(as("a")))); await assertSucceeds(getDoc(ev(as("m")))); await assertSucceeds(getDoc(ev(anon("k1"))));
  await assertSucceeds(getDocs(collection(anon("k1"), "organizations/o1/checkins")));
  await assertSucceeds(getDocs(query(collection(as("m"), "organizations/o1/checkins"), where("at", ">=", Timestamp.fromMillis(0)))));
  await assertFails(getDoc(ev(as("c")))); await assertFails(getDoc(ev(anon("k9")))); await assertFails(getDoc(ev(anon("k2")))); await assertFails(getDoc(ev(signedOut())));
  await assertFails(getDocs(collection(as("c"), "organizations/o1/checkins")));
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log("failed:", failures.join(" | "));
await env.cleanup();
process.exit(fail ? 1 : 0);
