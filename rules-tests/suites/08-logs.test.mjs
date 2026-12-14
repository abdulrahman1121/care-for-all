// Rules for daily log entries.
import { readFileSync } from "node:fs";
const [EMU_HOST, EMU_PORT_TEXT] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
const EMU_PORT = Number(EMU_PORT_TEXT);
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, deleteDoc, updateDoc, writeBatch, serverTimestamp, collection, getDocs, query, orderBy, limit, Timestamp } from "firebase/firestore";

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
  });
  try { await fn(); pass++; console.log("ok   ", name); }
  catch (e) { fail++; failures.push(name); console.log("FAIL ", name, "-", String(e.message).split("\n")[0]); }
}
const L = (uid, over = {}) => ({ personId: "p1", category: "meal", tone: "positive", detail: "Ate all of her lunch", source: "typed", loggedAt: Timestamp.now(), createdAt: ts(), authorUid: uid, ...over });
const lg = (db, id = "l1", org = "o1") => doc(db, "organizations", org, "logs", id);
const seedLog = (id = "l1", over = {}) => env.withSecurityRulesDisabled((ctx) => setDoc(lg(ctx.firestore(), id), { personId: "p1", category: "meal", tone: "positive", detail: "x", source: "typed", loggedAt: new Date(), createdAt: new Date(), authorUid: "a", ...over }));

// ---------- who may write ----------
await t("G1 the owner adds an entry", () => assertSucceeds(setDoc(lg(as("a")), L("a"))));
await t("G2 a plain member adds an entry", () => assertSucceeds(setDoc(lg(as("m")), L("m"))));
await t("G3 outsiders, other organizations' owners, tablets and signed-out visitors cannot", async () => {
  await assertFails(setDoc(lg(as("x")), L("x")));
  await assertFails(setDoc(lg(as("c")), L("c")));
  await assertFails(setDoc(lg(anon("k1")), L("k1")));
  await assertFails(setDoc(lg(signedOut()), L("x")));
});
await t("G4 authorUid must be the writer (no pretending to be someone else)", () => assertFails(setDoc(lg(as("m")), L("m", { authorUid: "a" }))));
await t("G5 createdAt must be the server time", () => assertFails(setDoc(lg(as("a")), L("a", { createdAt: new Date() }))));

// ---------- fields ----------
await t("G6 category and tone must be from the lists", async () => {
  for (const category of ["food", "MEAL", "", 1, null]) await assertFails(setDoc(lg(as("a"), "c" + String(category)), L("a", { category })));
  for (const tone of ["good", "bad", "", 2, null]) await assertFails(setDoc(lg(as("a"), "t" + String(tone)), L("a", { tone })));
  for (const category of ["meal", "nap", "mood", "activity", "health", "incident", "note"]) await assertSucceeds(setDoc(lg(as("a"), "ok" + category), L("a", { category })));
  for (const tone of ["positive", "neutral", "concern"]) await assertSucceeds(setDoc(lg(as("a"), "ok" + tone), L("a", { tone })));
});
await t("G7 minutes: only on a nap, a whole number 0 to 600", async () => {
  await assertSucceeds(setDoc(lg(as("a"), "n1"), L("a", { category: "nap", minutes: 45 })));
  await assertSucceeds(setDoc(lg(as("a"), "n2"), L("a", { category: "nap", minutes: 0 })));
  await assertSucceeds(setDoc(lg(as("a"), "n3"), L("a", { category: "nap", minutes: 600 })));
  await assertFails(setDoc(lg(as("a"), "n4"), L("a", { category: "nap", minutes: 601 })));
  await assertFails(setDoc(lg(as("a"), "n5"), L("a", { category: "nap", minutes: -1 })));
  await assertFails(setDoc(lg(as("a"), "n6"), L("a", { category: "nap", minutes: 45.5 })));
  await assertFails(setDoc(lg(as("a"), "n7"), L("a", { category: "nap", minutes: "45" })));
  await assertFails(setDoc(lg(as("a"), "n8"), L("a", { category: "meal", minutes: 45 })));
});
await t("G8 detail: 1 to 300 characters, not blank", async () => {
  await assertSucceeds(setDoc(lg(as("a"), "d1"), L("a", { detail: "x".repeat(300) })));
  await assertFails(setDoc(lg(as("a"), "d2"), L("a", { detail: "x".repeat(301) })));
  await assertFails(setDoc(lg(as("a"), "d3"), L("a", { detail: "" })));
  await assertFails(setDoc(lg(as("a"), "d4"), L("a", { detail: "   " })));
  await assertFails(setDoc(lg(as("a"), "d5"), L("a", { detail: 5 })));
});
await t("G9 source must be typed, voice or manual", async () => {
  for (const source of ["voice", "manual", "typed"]) await assertSucceeds(setDoc(lg(as("a"), "s" + source), L("a", { source })));
  for (const source of ["ai", "", 1]) await assertFails(setDoc(lg(as("a"), "sx" + source), L("a", { source })));
});
await t("G10 loggedAt: now, 5 minutes ago, 29 days ago fine; 31 days ago, 10 minutes ahead, text refused", async () => {
  await assertSucceeds(setDoc(lg(as("a"), "w1"), L("a", { loggedAt: minutes(-5) })));
  await assertSucceeds(setDoc(lg(as("a"), "w2"), L("a", { loggedAt: minutes(-29 * 24 * 60) })));
  await assertSucceeds(setDoc(lg(as("a"), "w3"), L("a", { loggedAt: minutes(4) })));
  await assertFails(setDoc(lg(as("a"), "w4"), L("a", { loggedAt: minutes(-31 * 24 * 60) })));
  await assertFails(setDoc(lg(as("a"), "w5"), L("a", { loggedAt: minutes(10) })));
  await assertFails(setDoc(lg(as("a"), "w6"), L("a", { loggedAt: "today" })));
});
await t("G11 exact fields: extra and missing fields refused", async () => {
  await assertFails(setDoc(lg(as("a")), { ...L("a"), mood: "x" }));
  for (const k of ["personId", "category", "tone", "detail", "source", "loggedAt", "createdAt", "authorUid"]) { const { [k]: _, ...rest } = L("a"); await assertFails(setDoc(lg(as("a"), "m" + k), rest)); }
});
await t("G12 only active roster people of THIS organization; path tricks refused", async () => {
  await assertFails(setDoc(lg(as("a")), L("a", { personId: "ghost" })));
  await assertFails(setDoc(lg(as("a")), L("a", { personId: "p2" }))); // archived
  await assertFails(setDoc(lg(as("a")), L("a", { personId: "q1" }))); // belongs to o2
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "organizations/o1/roster/p1/a/b"), { archived: false }));
  for (const personId of ["p1/a/b", "p1/x", "", " p1", 5, null, "p".repeat(129)]) await assertFails(setDoc(lg(as("a"), "px"), L("a", { personId })));
});
await t("G13 log ids: 64 plain characters fine; 65, spaces and dots refused", async () => {
  await assertSucceeds(setDoc(lg(as("a"), "A".repeat(64)), L("a")));
  await assertFails(setDoc(lg(as("a"), "A".repeat(65)), L("a")));
  await assertFails(setDoc(lg(as("a"), "a b"), L("a")));
  await assertFails(setDoc(lg(as("a"), "a.b"), L("a")));
});

// ---------- immutability, retries, deletion ----------
await t("G14 entries cannot be edited by anyone, and a retry with the same id is refused (never two entries)", async () => {
  await assertSucceeds(setDoc(lg(as("a"), "same"), L("a")));
  await assertFails(setDoc(lg(as("a"), "same"), L("a")));
  await assertFails(updateDoc(lg(as("a"), "same"), { detail: "changed" }));
  await assertFails(updateDoc(lg(as("m"), "same"), { tone: "concern" }));
  if ((await getDocs(collection(as("a"), "organizations/o1/logs"))).size !== 1) throw new Error("expected exactly one entry");
});
await t("G15 only the owner can delete an entry", async () => {
  await seedLog();
  await assertFails(deleteDoc(lg(as("m"))));
  await assertFails(deleteDoc(lg(as("c"))));
  await assertFails(deleteDoc(lg(anon("k1"))));
  await assertFails(deleteDoc(lg(signedOut())));
  await assertSucceeds(deleteDoc(lg(as("a"))));
});

// ---------- reading ----------
await t("G16 members read and list (newest first); outsiders, other organizations and tablets cannot", async () => {
  await seedLog("l1", { loggedAt: new Date(Date.now() - 1000) }); await seedLog("l2", { loggedAt: new Date() });
  await assertSucceeds(getDoc(lg(as("a")))); await assertSucceeds(getDoc(lg(as("m"))));
  const snap = await assertSucceeds(getDocs(query(collection(as("m"), "organizations/o1/logs"), orderBy("loggedAt", "desc"), limit(50))));
  if (snap.docs[0].id !== "l2") throw new Error("not newest first");
  await assertFails(getDoc(lg(as("x")))); await assertFails(getDoc(lg(as("c")))); await assertFails(getDoc(lg(anon("k1")))); await assertFails(getDoc(lg(signedOut())));
  await assertFails(getDocs(query(collection(as("c"), "organizations/o1/logs"), orderBy("loggedAt", "desc"), limit(50))));
});

// ---------- the rules engine's limit on lookups in ONE batch ----------
await t("G17 a batch of 10 entries about 10 different people is accepted", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => { for (let i = 0; i < 25; i++) await setDoc(doc(ctx.firestore(), "organizations/o1/roster/b" + i), { firstName: "B" + i, lastInitial: "X", archived: false, updatedAt: new Date() }); });
  const db = as("a"); const b = writeBatch(db); for (let i = 0; i < 10; i++) b.set(lg(db, "bb" + i), L("a", { personId: "b" + i })); await assertSucceeds(b.commit());
});
await t("G18 a batch of 40 entries about 3 people is accepted (repeated people are looked up once)", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => { for (let i = 0; i < 3; i++) await setDoc(doc(ctx.firestore(), "organizations/o1/roster/c" + i), { firstName: "C" + i, lastInitial: "X", archived: false, updatedAt: new Date() }); });
  const db = as("a"); const b = writeBatch(db); for (let i = 0; i < 40; i++) b.set(lg(db, "cc" + i), L("a", { personId: "c" + (i % 3) })); await assertSucceeds(b.commit());
});

await t("G19 THE LIMIT: one batch may touch 19 different people, 20 is refused by the rules engine (20 lookups per batch, one is the membership check); the app splits saves at 15", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => { for (let i = 0; i < 25; i++) await setDoc(doc(ctx.firestore(), "organizations/o1/roster/d" + i), { firstName: "D" + i, lastInitial: "X", archived: false, updatedAt: new Date() }); });
  let db = as("a"); let b = writeBatch(db); for (let i = 0; i < 19; i++) b.set(lg(db, "x" + i), L("a", { personId: "d" + i })); await assertSucceeds(b.commit());
  db = as("a"); b = writeBatch(db); for (let i = 0; i < 20; i++) b.set(lg(db, "y" + i), L("a", { personId: "d" + i })); await assertFails(b.commit());
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log("failed:", failures.join(" | "));
await env.cleanup();
process.exit(fail ? 1 : 0);
