import { readFileSync } from "node:fs";
// emulators:exec sets FIRESTORE_EMULATOR_HOST (host:port); fall back to the repo default.
const [EMU_HOST, EMU_PORT_TEXT] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
const EMU_PORT = Number(EMU_PORT_TEXT);
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, deleteDoc, updateDoc, writeBatch, serverTimestamp, collection, getDocs, query, where, deleteField } from "firebase/firestore";

const env = await initializeTestEnvironment({
  projectId: "demo-rules",
  firestore: { rules: readFileSync(process.env.RULES ?? new URL("../../firestore.rules", import.meta.url), "utf8"), host: EMU_HOST, port: EMU_PORT },
});
let pass = 0, fail = 0;
const failures = [];
async function t(name, fn) {
  await env.clearFirestore(); lastSeed = null;
  // every test starts with: organization o1 owned by "a", organization o2 owned by "c", and "m" a non-owner member of o1
  const seed = async (uid, orgId) => { const d = env.authenticatedContext(uid).firestore(); const b = writeBatch(d);
    b.set(doc(d, "organizations", orgId), { name: "Org " + orgId, type: "childcare", modules: ["overview", "people"], ownerUid: uid, createdAt: serverTimestamp() });
    b.set(doc(d, "organizations", orgId, "members", uid), { role: "owner", createdAt: serverTimestamp() });
    b.set(doc(d, "users", uid), { orgId, updatedAt: serverTimestamp() }, { merge: true }); await b.commit(); };
  await seed("a", "o1"); await seed("c", "o2");
  await env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), "organizations/o1/members/m"), { role: "member", createdAt: new Date() }));
  try { await fn(); pass++; console.log("ok   ", name); }
  catch (e) { fail++; failures.push(name); console.log("FAIL ", name, "-", String(e.message).split("\n")[0]); }
}
const as = (uid) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();
const ts = () => serverTimestamp();
const P = (over = {}) => ({ firstName: "Ada", lastName: "Lovelace", dateOfBirth: "2020-05-17", contactFirstName: "Anne", contactLastName: "Byron",
  contactPhone: "+12069871243", archived: false, createdAt: ts(), updatedAt: ts(), ...over });
const ref = (db, id = "p1", org = "o1") => doc(db, "organizations", org, "people", id);
const seedPerson = (over = {}, id = "p1", org = "o1") => { lastSeed = P(over); return env.withSecurityRulesDisabled(ctx => setDoc(ref(ctx.firestore(), id, org), P({ createdAt: new Date(), updatedAt: new Date(), ...over }))); };

// ---- roster-aware helpers (the new rules need the roster entry in the same batch) ----
const rref = (db, id = "p1", org = "o1") => doc(db, "organizations", org, "roster", id);
const initialOf = (n) => (typeof n === "string" ? n.trim().slice(0, 1) : "?");
const rosterOf = (p) => ({ firstName: p.firstName, lastInitial: initialOf(p.lastName), archived: p.archived, updatedAt: ts() });
let lastSeed = null;
const create = (db, over, id = "p1", org = "o1") => { const p = P(over); const b = writeBatch(db); b.set(ref(db, id, org), p); b.set(rref(db, id, org), rosterOf(p)); return b.commit(); };
const upd = (db, patch, id = "p1", org = "o1") => { const merged = { ...(lastSeed ?? P()) }; for (const [k, v] of Object.entries(patch)) if (!(v && v.constructor && /DeleteFieldValue/.test(v.constructor.name))) merged[k] = v; const b = writeBatch(db); b.update(ref(db, id, org), patch); b.set(rref(db, id, org), rosterOf(merged)); return b.commit(); };
const without = (k) => { const o = {}; o[k] = undefined; return o; };
const omit = (obj, k) => { const { [k]: _, ...rest } = obj; return rest; };


const R = (over = {}) => ({ firstName: "Ada", lastInitial: "L", archived: false, updatedAt: ts(), ...over });
const batch = (db, person, roster, id = "p1", org = "o1") => { const b = writeBatch(db); if (person) b.set(ref(db, id, org), person); if (roster) b.set(rref(db, id, org), roster); return b.commit(); };
const seedRoster = (over = {}, id = "p1", org = "o1") => env.withSecurityRulesDisabled(ctx => setDoc(rref(ctx.firestore(), id, org), { firstName: "Ada", lastInitial: "L", archived: false, updatedAt: new Date(), ...over }));
const getAnon = (uid = "k1") => env.authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } }).firestore();

// ---------- roster: happy paths ----------
await t("R1 add a person with its roster entry", () => assertSucceeds(batch(as("a"), P(), R())));
await t("R2 rename a person: roster follows in the same batch", async () => { await seedPerson(); await seedRoster(); const db = as("a"); const b = writeBatch(db); b.update(ref(db), { firstName: "Grace", updatedAt: ts() }); b.set(rref(db), R({ firstName: "Grace" })); await assertSucceeds(b.commit()); });
await t("R3 archive and restore keep the roster in step", async () => { await seedPerson(); await seedRoster();
  let db = as("a"); let b = writeBatch(db); b.update(ref(db), { archived: true, updatedAt: ts() }); b.set(rref(db), R({ archived: true })); await assertSucceeds(b.commit());
  await env.withSecurityRulesDisabled(ctx => setDoc(ref(ctx.firestore()), P({ archived: true, createdAt: new Date(), updatedAt: new Date() })));
  db = as("a"); b = writeBatch(db); b.update(ref(db), { archived: false, updatedAt: ts() }); b.set(rref(db), R({ archived: false })); await assertSucceeds(b.commit()); });
await t("R4 any member can read and list the roster; an outsider cannot", async () => { await seedRoster();
  await assertSucceeds(getDoc(rref(as("m")))); await assertSucceeds(getDocs(collection(as("m"), "organizations/o1/roster")));
  await assertFails(getDoc(rref(as("x")))); await assertFails(getDocs(collection(as("x"), "organizations/o1/roster"))); await assertFails(getDoc(rref(anon()))); await assertFails(getDoc(rref(as("c")))); });
await t("R5 BACKFILL: a roster entry for an existing legacy person, written alone", async () => { await seedPerson(); await assertSucceeds(setDoc(rref(as("a")), R())); });
await t("R6 a phone-only edit still needs the roster entry re-stamped in the same batch", async () => { await seedPerson(); await seedRoster();
  const db = as("a"); await assertFails(updateDoc(ref(db), { contactFirstName: "Zed", updatedAt: ts() }));
  const b = writeBatch(db); b.update(ref(db), { contactFirstName: "Zed", updatedAt: ts() }); b.set(rref(db), R()); await assertSucceeds(b.commit()); });

// ---------- roster: drift and abuse must be refused ----------
await t("D1 person created WITHOUT a roster entry", () => assertFails(batch(as("a"), P(), null)));
await t("D2 roster with the wrong first name", () => assertFails(batch(as("a"), P(), R({ firstName: "Eve" }))));
await t("D3 roster with the wrong initial", () => assertFails(batch(as("a"), P(), R({ lastInitial: "X" }))));
await t("D4 roster archived flag out of step", async () => { await assertFails(batch(as("a"), P(), R({ archived: true }))); });
await t("D5 roster with an extra field (birth date smuggled in)", () => assertFails(batch(as("a"), P(), R({ dateOfBirth: "2020-05-17" }))));
await t("D6 roster missing a field", async () => { for (const k of ["firstName", "lastInitial", "archived", "updatedAt"]) { const r = R(); delete r[k]; await assertFails(batch(as("a"), P(), r, "q" + k)); } });
await t("D7 roster with a long 'initial' (the whole last name)", () => assertFails(batch(as("a"), P(), R({ lastInitial: "Lovelace" }))));
await t("D8 roster initial '.' (a regex character) is not a wildcard", () => assertFails(batch(as("a"), P(), R({ lastInitial: "." }))));
await t("D9 STALE roster: rename the person but leave the old roster entry", async () => { await seedPerson(); await seedRoster();
  await assertFails(updateDoc(ref(as("a")), { firstName: "Grace", updatedAt: ts() })); });
await t("D10 roster updatedAt from the client clock", () => assertFails(batch(as("a"), P(), R({ updatedAt: new Date() }))));
await t("D11 roster entry for a person that does not exist", () => assertFails(setDoc(rref(as("a"), "ghost"), R())));
await t("D12 roster entry that disagrees with the stored person (alone)", async () => { await seedPerson(); await assertFails(setDoc(rref(as("a")), R({ firstName: "Eve" }))); });
await t("D18 roster-only (backfill) with the wrong initial is refused", async () => { await seedPerson(); await assertFails(setDoc(rref(as("a")), R({ lastInitial: "X" }))); });
await t("D19 roster-only (backfill) with the wrong archived flag is refused", async () => { await seedPerson(); await assertFails(setDoc(rref(as("a")), R({ archived: true }))); });
await t("D20 roster-only (backfill) with a client-clock updatedAt is refused", async () => { await seedPerson(); await assertFails(setDoc(rref(as("a")), R({ updatedAt: new Date() }))); });
await t("D13 non-owner member cannot write the roster", async () => { await seedPerson(); await assertFails(setDoc(rref(as("m")), R())); });
await t("D14 outsider and another org's owner cannot write the roster", async () => { await seedPerson(); await assertFails(setDoc(rref(as("x")), R())); await assertFails(setDoc(rref(as("c")), R())); await assertFails(setDoc(rref(as("c"), "p1", "o1"), R())); });
await t("D15 nobody can delete a roster entry", async () => { await seedPerson(); await seedRoster(); await assertFails(deleteDoc(rref(as("a")))); await assertFails(deleteDoc(rref(as("m")))); });
await t("D16 roster of one person pointing at another person's data", async () => { await seedPerson({}, "p1"); await seedPerson({ firstName: "Bo", lastName: "Zed" }, "p2");
  await assertFails(setDoc(rref(as("a"), "p1"), R({ firstName: "Bo", lastInitial: "Z" }))); });
await t("D17 writing person p2 while only p1's roster is in the batch", async () => { const db = as("a"); const b = writeBatch(db); b.set(ref(db, "p2"), P()); b.set(rref(db, "p1"), R()); await assertFails(b.commit()); });

// ---------- names that are awkward for an 'initial' ----------
const odd = [["(Lee)", "("], [".Hall", "."], ["*Star", "*"], ["[Bo]", "["], ["\\Back", "\\"], ["Ö'Brien", "Ö"], ["élan", "é"], ["Ñandú", "Ñ"], ["李", "李"], ["Ωmega", "Ω"], ["O'Neil", "O"]];
await t("N1 awkward first characters in last names work and must match exactly", async () => { for (const [name, ini] of odd) { await assertSucceeds(batch(as("a"), P({ lastName: name }), R({ lastInitial: ini }), "n" + odd.findIndex(o => o[0] === name))); }
  await assertFails(batch(as("a"), P({ lastName: "(Lee)" }), R({ lastInitial: "L" }), "bad1")); await assertFails(batch(as("a"), P({ lastName: "Ö'Brien" }), R({ lastInitial: "O" }), "bad2")); });
await t("N2 astral-plane first characters (rare CJK, emoji) work, matched as ONE character", async () => {
  for (const [i, name] of ["𠮷田", "😀Smith", "𠮷"].entries()) { const ini = Array.from(name)[0]; await assertSucceeds(batch(as("a"), P({ lastName: name }), R({ lastInitial: ini }), "as" + i)); } });
await t("N3 astral names: half a character, two letters, the wrong character and mismatched widths are refused", async () => {
  await assertFails(batch(as("a"), P({ lastName: "𠮷田" }), R({ lastInitial: "田" }), "s1"));
  await assertFails(batch(as("a"), P({ lastName: "𠮷田" }), R({ lastInitial: "𠮷田" }), "s2"));
  await assertFails(batch(as("a"), P({ lastName: "Smith" }), R({ lastInitial: "Sm" }), "s3"));
  await assertFails(batch(as("a"), P({ lastName: "A" }), R({ lastInitial: "𠮷" }), "s4"));
  await assertFails(batch(as("a"), P({ lastName: "𠮷田" }), R({ lastInitial: "A" }), "s5")); });

// ---------- the anonymous guard ----------
await t("G1 an anonymous identity cannot create a profile", () => assertFails(setDoc(doc(getAnon("k1"), "users", "k1"), { updatedAt: ts() })));
await t("G2 an anonymous identity cannot register an organization", async () => { const d = getAnon("k2"); const b = writeBatch(d);
  b.set(doc(d, "organizations", "ox"), { name: "Junk", type: "childcare", modules: ["overview"], ownerUid: "k2", createdAt: ts() });
  b.set(doc(d, "organizations", "ox", "members", "k2"), { role: "owner", createdAt: ts() });
  b.set(doc(d, "users", "k2"), { orgId: "ox", updatedAt: ts() }); await assertFails(b.commit()); });
await t("G3 control: the same registration as a normal account works", async () => { const d = as("real"); const b = writeBatch(d);
  b.set(doc(d, "organizations", "ox"), { name: "Real", type: "childcare", modules: ["overview"], ownerUid: "real", createdAt: ts() });
  b.set(doc(d, "organizations", "ox", "members", "real"), { role: "owner", createdAt: ts() });
  b.set(doc(d, "users", "real"), { orgId: "ox", updatedAt: ts() }); await assertSucceeds(b.commit()); });
await t("G4 even an anonymous uid that HAS a membership document gets nothing yet (kiosk access comes in the next branch)", async () => {
  await env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), "organizations/o1/members/k3"), { role: "member", createdAt: new Date() })); await seedPerson(); await seedRoster();
  const d = getAnon("k3"); await assertFails(getDoc(ref(d))); await assertFails(getDoc(rref(d))); await assertFails(getDocs(collection(d, "organizations/o1/roster"))); await assertFails(getDoc(doc(d, "organizations/o1"))); });
await t("G5 an anonymous identity cannot write a person or roster entry", async () => { const d = getAnon("k4"); await assertFails(batch(d, P(), R())); });
await t("G6 token with no sign_in_provider claim at all is refused, not crashed into 'allow'", async () => {
  const d = env.authenticatedContext("w1", { firebase: {} }).firestore(); await assertFails(setDoc(doc(d, "users", "w1"), { updatedAt: ts() })); });

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log("failed:", failures.join(" | "));
await env.cleanup();
process.exit(fail ? 1 : 0);
