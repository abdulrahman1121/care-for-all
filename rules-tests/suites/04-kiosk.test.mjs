// Rules for tablet pairing: pairingCodes, kiosks, and what a paired tablet may read.
import { readFileSync } from "node:fs";
// emulators:exec sets FIRESTORE_EMULATOR_HOST (host:port); fall back to the repo default.
const [EMU_HOST, EMU_PORT_TEXT] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
const EMU_PORT = Number(EMU_PORT_TEXT);
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, deleteDoc, updateDoc, writeBatch, serverTimestamp, collection, getDocs, query, where, Timestamp } from "firebase/firestore";

const env = await initializeTestEnvironment({
  projectId: "demo-rules",
  firestore: { rules: readFileSync(process.env.RULES ?? new URL("../../firestore.rules", import.meta.url), "utf8"), host: EMU_HOST, port: EMU_PORT },
});
let pass = 0, fail = 0;
const failures = [];
const ts = () => serverTimestamp();
const as = (uid) => env.authenticatedContext(uid).firestore();
const anon = (uid) => env.authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } }).firestore();
const signedOut = () => env.unauthenticatedContext().firestore();
const CODE = "ABCD2345";
const CODE2 = "WXYZ6789";

async function t(name, fn) {
  await env.clearFirestore();
  // o1 owned by "a" (with "m" a plain member), o2 owned by "c". Person p1 in o1 with a roster entry.
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    for (const [org, owner] of [["o1", "a"], ["o2", "c"]]) {
      await setDoc(doc(d, "organizations", org), { name: "Org " + org, type: "childcare", modules: ["overview", "people"], ownerUid: owner, createdAt: new Date() });
      await setDoc(doc(d, "organizations", org, "members", owner), { role: "owner", createdAt: new Date() });
      await setDoc(doc(d, "users", owner), { orgId: org, updatedAt: new Date() });
    }
    await setDoc(doc(d, "organizations/o1/members/m"), { role: "member", createdAt: new Date() });
    await setDoc(doc(d, "organizations/o1/roster/p1"), { firstName: "Ada", lastInitial: "L", archived: false, updatedAt: new Date() });
    await setDoc(doc(d, "organizations/o2/roster/q1"), { firstName: "Bob", lastInitial: "K", archived: false, updatedAt: new Date() });
  });
  try { await fn(); pass++; console.log("ok   ", name); }
  catch (e) { fail++; failures.push(name); console.log("FAIL ", name, "-", String(e.message).split("\n")[0]); }
}


// ---- helpers ----
const codeDoc = (db, code = CODE) => doc(db, "pairingCodes", code);
const makeCode = (db, uid, code = CODE, over = {}) => setDoc(codeDoc(db, code), { kioskUid: uid, createdAt: ts(), ...over });
const seedCode = (uid, code = CODE, minutesAgo = 0) => env.withSecurityRulesDisabled((ctx) =>
  setDoc(codeDoc(ctx.firestore(), code), { kioskUid: uid, createdAt: Timestamp.fromMillis(Date.now() - minutesAgo * 60_000) }));
const kioskDoc = (db, uid) => doc(db, "kiosks", uid);
const K = (over = {}) => ({ orgId: "o1", name: "Front desk", code: CODE, createdAt: ts(), createdBy: "a", ...over });
// Pairing as the app does it: one batch that creates the kiosk document and removes the single-use code.
const pair = (db, uid, over = {}, { keepCode = false, code = over.code ?? CODE } = {}) => {
  const b = writeBatch(db); b.set(kioskDoc(db, uid), K(over));
  if (!keepCode) b.delete(codeDoc(db, code));
  return b.commit();
};
const seedKiosk = (uid, orgId = "o1", over = {}) => env.withSecurityRulesDisabled((ctx) =>
  setDoc(kioskDoc(ctx.firestore(), uid), { orgId, name: "Tablet " + uid, code: CODE, createdAt: new Date(), createdBy: orgId === "o1" ? "a" : "c", ...over }));

// ---------- making a pairing code (the tablet) ----------
await t("P1 an anonymous tablet makes a code for itself", () => assertSucceeds(makeCode(anon("k1"), "k1")));
await t("P2 ...but not for another tablet's uid", () => assertFails(makeCode(anon("k1"), "k2")));
await t("P3 a real signed-in person cannot make a code", () => assertFails(makeCode(as("a"), "a")));
await t("P4 a signed-out visitor cannot make a code", () => assertFails(makeCode(signedOut(), "k1")));
for (const bad of ["abcd2345", "ABCD234", "ABCD23456", "ABCD0345", "ABCDO345", "ABCD1345", "ABCDI345", "ABCD 345", "ABCD-345", "ABCD234é"]) {
  await t(`P5 bad code format refused: "${bad}"`, () => assertFails(makeCode(anon("k1"), "k1", bad)));
}
await t("P6 extra fields refused (an attacker cannot pre-fill orgId or expiresAt)", async () => {
  await assertFails(makeCode(anon("k1"), "k1", CODE, { orgId: "o1" }));
  await assertFails(makeCode(anon("k1"), "k1", CODE, { expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000) }));
});
await t("P7 createdAt must be the server time, not the tablet's clock", () => assertFails(makeCode(anon("k1"), "k1", CODE, { createdAt: new Date() })));
await t("P8 an existing code cannot be taken over by another tablet", async () => {
  await seedCode("k1");
  await assertFails(makeCode(anon("k2"), "k2")); // same code id, different uid: this is an update, which is refused
  await assertFails(makeCode(anon("k1"), "k1")); // not even by its owner (no update)
});
await t("P9 a code cannot be edited afterwards", async () => {
  await seedCode("k1");
  await assertFails(updateDoc(codeDoc(anon("k1")), { createdAt: ts() }));
});
await t("P10 only real signed-in people can look a code up; nobody can list codes", async () => {
  await seedCode("k1");
  await assertSucceeds(getDoc(codeDoc(as("a"))));
  await assertFails(getDoc(codeDoc(anon("k2"))));
  await assertFails(getDoc(codeDoc(signedOut())));
  await assertFails(getDocs(collection(as("a"), "pairingCodes")));
});

// ---------- pairing (the owner) ----------
await t("K1 the owner pairs a tablet: kiosk document created, code consumed", async () => {
  await seedCode("k1");
  await assertSucceeds(pair(as("a"), "k1"));
  await env.withSecurityRulesDisabled(async (ctx) => {
    if (!(await getDoc(kioskDoc(ctx.firestore(), "k1"))).exists()) throw new Error("kiosk doc missing");
    if ((await getDoc(codeDoc(ctx.firestore(), CODE))).exists()) throw new Error("code not consumed");
  });
});
await t("K2 pairing without deleting the code also works (deleting is hygiene, not security)", async () => {
  await seedCode("k1"); await assertSucceeds(pair(as("a"), "k1", {}, { keepCode: true }));
});
await t("K3 a plain member (not owner) cannot pair", async () => { await seedCode("k1"); await assertFails(pair(as("m"), "k1")); });
await t("K4 the owner of ANOTHER organization cannot pair into this one", async () => { await seedCode("k1"); await assertFails(pair(as("c"), "k1", { createdBy: "c" })); });
await t("K5 a code made by tablet k1 cannot pair a different uid", async () => { await seedCode("k1"); await assertFails(pair(as("a"), "k2")); });
await t("K6 a code that does not exist cannot pair", () => assertFails(pair(as("a"), "k1")));
await t("K7 expiry: 14 minutes old works, 16 minutes old is refused", async () => {
  await seedCode("k1", CODE, 14); await assertSucceeds(pair(as("a"), "k1"));
  await seedCode("k2", CODE2, 16); await assertFails(pair(as("a"), "k2", { code: CODE2 }));
});
await t("K8 tablet names: 40 characters fine; empty, blank, 41 characters refused", async () => {
  await seedCode("k1");
  await assertFails(pair(as("a"), "k1", { name: "" }));
  await assertFails(pair(as("a"), "k1", { name: "   " }));
  await assertFails(pair(as("a"), "k1", { name: "x".repeat(41) }));
  await assertFails(pair(as("a"), "k1", { name: 5 }));
  await assertSucceeds(pair(as("a"), "k1", { name: "x".repeat(40) }));
});
await t("K9 the kiosk document shape is enforced", async () => {
  await seedCode("k1");
  await assertFails(setDoc(kioskDoc(as("a"), "k1"), { ...K(), role: "admin" }));
  const { name, ...noName } = K(); await assertFails(setDoc(kioskDoc(as("a"), "k1"), noName));
  await assertFails(pair(as("a"), "k1", { createdBy: "someone-else" }));
  await assertFails(pair(as("a"), "k1", { createdAt: new Date() }));
  await assertFails(pair(as("a"), "k1", { orgId: 7 }));
});
await t("K10 a tablet cannot pair itself", async () => { await seedCode("k1"); await assertFails(setDoc(kioskDoc(anon("k1"), "k1"), K({ createdBy: "k1" }))); });
await t("K11 a paired tablet cannot be re-paired to another organization", async () => {
  await seedCode("k1"); await assertSucceeds(pair(as("a"), "k1", {}, { keepCode: true }));
  await assertFails(pair(as("c"), "k1", { orgId: "o2", createdBy: "c" }, { keepCode: true }));
});
await t("K12 deleting a code: only as part of a real pairing by the owner", async () => {
  await seedCode("k1");
  await assertFails(deleteDoc(codeDoc(as("a"))));            // alone
  await assertFails(deleteDoc(codeDoc(anon("k1"))));         // the tablet itself
  await assertFails(deleteDoc(codeDoc(signedOut())));
  const dbc = as("c"); const b = writeBatch(dbc); b.set(kioskDoc(dbc, "k1"), K({ orgId: "o2", createdBy: "c" })); b.delete(codeDoc(dbc));
  await assertSucceeds(b.commit()); // the owner of o2 pairing it into o2 is a legitimate use of the code
});
await t("K13 a member cannot sneak a code deletion into a kiosk document for an organization they do not own", async () => {
  await seedCode("k1");
  const db = as("m"); const b = writeBatch(db); b.set(kioskDoc(db, "k1"), K({ createdBy: "m" })); b.delete(codeDoc(db));
  await assertFails(b.commit());
});

// The three checks above (owner, same organization, same tablet) are ALSO enforced by the code-deletion rule when the code is
// deleted in the same batch. These cases keep the code out of the batch so the kiosk-create rule is proven on its own.
await t("K3b a plain member cannot create the kiosk document (code left alone)", async () => { await seedCode("k1"); await assertFails(pair(as("m"), "k1", { createdBy: "m" }, { keepCode: true })); });
await t("K4b the owner of another organization cannot create it either (code left alone)", async () => { await seedCode("k1"); await assertFails(pair(as("c"), "k1", { createdBy: "c" }, { keepCode: true })); });
await t("K5b a code made by k1 cannot create a kiosk document for k2 (code left alone)", async () => { await seedCode("k1"); await assertFails(pair(as("a"), "k2", {}, { keepCode: true })); });
await t("K14 deleting a leftover code of an already paired tablet: only that organization's owner", async () => {
  await seedCode("k1"); await assertSucceeds(pair(as("a"), "k1", {}, { keepCode: true }));
  await assertFails(deleteDoc(codeDoc(as("m"))));
  await assertFails(deleteDoc(codeDoc(as("c"))));
  await assertSucceeds(deleteDoc(codeDoc(as("a"))));
});

// ---------- what a tablet can read ----------
await t("G1 a paired tablet reads its own kiosk document and the roster of ITS organization only", async () => {
  await seedKiosk("k1"); const db = anon("k1");
  await assertSucceeds(getDoc(kioskDoc(db, "k1")));
  await assertSucceeds(getDoc(doc(db, "organizations/o1/roster/p1")));
  await assertSucceeds(getDocs(collection(db, "organizations/o1/roster")));
  await assertFails(getDoc(doc(db, "organizations/o2/roster/q1")));
  await assertFails(getDocs(collection(db, "organizations/o2/roster")));
});
await t("G2 a paired tablet cannot read full records, the organization, members, or other tablets", async () => {
  await seedKiosk("k1"); await seedKiosk("k9", "o2"); const db = anon("k1");
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "organizations/o1/people/p1"), { firstName: "Ada" }));
  await assertFails(getDoc(doc(db, "organizations/o1/people/p1")));
  await assertFails(getDocs(collection(db, "organizations/o1/people")));
  await assertFails(getDoc(doc(db, "organizations/o1")));
  await assertFails(getDoc(doc(db, "organizations/o1/members/a")));
  await assertFails(getDoc(kioskDoc(db, "k9")));
  await assertFails(getDocs(collection(db, "kiosks")));
  await assertFails(getDoc(doc(db, "users/a")));
});
await t("G3 a paired tablet cannot write anything it should not", async () => {
  await seedKiosk("k1"); const db = anon("k1");
  await assertFails(setDoc(doc(db, "organizations/o1/roster/p1"), { firstName: "Hax", lastInitial: "H", archived: false, updatedAt: ts() }));
  await assertFails(setDoc(doc(db, "organizations/o1/roster/new"), { firstName: "Hax", lastInitial: "H", archived: false, updatedAt: ts() }));
  await assertFails(setDoc(doc(db, "organizations/o1/people/p9"), { firstName: "Hax" }));
  await assertFails(updateDoc(kioskDoc(db, "k1"), { orgId: "o2" }));
  await assertFails(deleteDoc(kioskDoc(db, "k1"))); // a tablet cannot "unpair" itself either: that is the owner's call
  await assertFails(setDoc(doc(db, "users/k1"), { orgId: "o1", updatedAt: ts() }));
});
await t("G4 an unpaired tablet can ask about its own document (it simply is not there) but reads nothing else", async () => {
  const db = anon("k1");
  const snap = await assertSucceeds(getDoc(kioskDoc(db, "k1")));
  if (snap.exists()) throw new Error("should not exist");
  await assertFails(getDoc(doc(db, "organizations/o1/roster/p1")));
  await assertFails(getDoc(kioskDoc(db, "k2")));
});
await t("G5 revoking: once the owner deletes the kiosk document the tablet loses access", async () => {
  await seedKiosk("k1"); const db = anon("k1");
  await assertSucceeds(getDoc(doc(db, "organizations/o1/roster/p1")));
  await assertSucceeds(deleteDoc(kioskDoc(as("a"), "k1")));
  await assertFails(getDoc(doc(anon("k1"), "organizations/o1/roster/p1")));
});
await t("G6 a person with a real account is not a tablet: a kiosk document does not make a real uid a kiosk", async () => {
  await seedKiosk("someone"); // a kiosk doc whose id equals a real (non-anonymous) user's uid
  await assertFails(getDoc(doc(as("someone"), "organizations/o1/roster/p1"))); // not a member, and not anonymous
});

// ---------- what an owner can do with tablets ----------
await t("O1 the owner lists their tablets (with the organization filter) and reads one", async () => {
  await seedKiosk("k1"); await seedKiosk("k2"); await seedKiosk("k9", "o2");
  const snap = await assertSucceeds(getDocs(query(collection(as("a"), "kiosks"), where("orgId", "==", "o1"))));
  if (snap.size !== 2) throw new Error("expected 2 tablets, got " + snap.size);
  await assertSucceeds(getDoc(kioskDoc(as("a"), "k1")));
});
await t("O2 listing without the filter, another organization's tablets, or as a plain member is refused", async () => {
  await seedKiosk("k1"); await seedKiosk("k9", "o2");
  await assertFails(getDocs(collection(as("a"), "kiosks")));
  await assertFails(getDocs(query(collection(as("a"), "kiosks"), where("orgId", "==", "o2"))));
  await assertFails(getDocs(query(collection(as("m"), "kiosks"), where("orgId", "==", "o1"))));
  await assertFails(getDoc(kioskDoc(as("a"), "k9")));
  await assertFails(getDoc(kioskDoc(as("m"), "k1")));
  await assertFails(getDocs(query(collection(signedOut(), "kiosks"), where("orgId", "==", "o1"))));
});
await t("O3 revoking: only the owner of that organization; renaming is not allowed", async () => {
  await seedKiosk("k1");
  await assertFails(deleteDoc(kioskDoc(as("m"), "k1")));
  await assertFails(deleteDoc(kioskDoc(as("c"), "k1")));
  await assertFails(deleteDoc(kioskDoc(signedOut(), "k1")));
  await assertFails(updateDoc(kioskDoc(as("a"), "k1"), { name: "New" }));
  await assertSucceeds(deleteDoc(kioskDoc(as("a"), "k1")));
});
await t("O4 existing roster reads still work for members and still fail for outsiders and unpaired tablets", async () => {
  await assertSucceeds(getDoc(doc(as("m"), "organizations/o1/roster/p1")));
  await assertFails(getDoc(doc(as("c"), "organizations/o1/roster/p1")));
  await assertFails(getDoc(doc(anon("k1"), "organizations/o1/roster/p1")));
  await assertFails(getDoc(doc(signedOut(), "organizations/o1/roster/p1")));
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log("failed:", failures.join(" | "));
await env.cleanup();
process.exit(fail ? 1 : 0);
