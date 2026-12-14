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

// ---------- happy paths ----------
await t("H1 owner adds a person (no email)", () => assertSucceeds(create(as("a"), {})));
await t("H2 owner adds a person with email", () => assertSucceeds(create(as("a"), { contactEmail: "anne@example.com" })));
await t("H3 owner edits details", async () => { await seedPerson(); await assertSucceeds(upd(as("a"), { lastName: "King", updatedAt: ts() })); });
await t("H4 owner archives", async () => { await seedPerson(); await assertSucceeds(upd(as("a"), { archived: true, updatedAt: ts() })); });
await t("H5 owner restores", async () => { await seedPerson({ archived: true }); await assertSucceeds(upd(as("a"), { archived: false, updatedAt: ts() })); });
await t("H6 owner adds an email later", async () => { await seedPerson(); await assertSucceeds(upd(as("a"), { contactEmail: "a@b.co", updatedAt: ts() })); });
await t("H7 owner REMOVES the email field", async () => { await seedPerson({ contactEmail: "a@b.co" }); await assertSucceeds(upd(as("a"), { contactEmail: deleteField(), updatedAt: ts() })); });
await t("H8 owner reads one and lists all", async () => { await seedPerson(); await assertSucceeds(getDoc(ref(as("a")))); await assertSucceeds(getDocs(collection(as("a"), "organizations/o1/people"))); });
await t("H9 non-owner member can read one, list, and query", async () => { await seedPerson(); await assertSucceeds(getDoc(ref(as("m")))); await assertSucceeds(getDocs(collection(as("m"), "organizations/o1/people"))); await assertSucceeds(getDocs(query(collection(as("m"), "organizations/o1/people"), where("archived", "==", false)))); });
await t("H10 boundary values: 50-char names, 1900-01-01, leap day, +1 and foreign numbers", async () => {
  await assertSucceeds(create(as("a"), { firstName: "x".repeat(50), lastName: "y".repeat(50), contactFirstName: "z".repeat(50), contactLastName: "w".repeat(50) }, "b1"));
  await assertSucceeds(create(as("a"), { dateOfBirth: "1900-01-01" }, "b2"));
  await assertSucceeds(create(as("a"), { dateOfBirth: "2020-02-29" }, "b3"));
  await assertSucceeds(create(as("a"), { contactPhone: "+447911123456" }, "b4"));
  await assertSucceeds(create(as("a"), { contactPhone: "+4535123456" }, "b5"));   // Denmark: 10 digits in total
  await assertSucceeds(create(as("a"), { contactPhone: "+8613812345678" }, "b6")); });
await t("H11 a birth date of today is accepted", () => assertSucceeds(create(as("a"), { dateOfBirth: new Date().toISOString().slice(0, 10) })));

// ---------- who is refused ----------
await t("W1 non-owner member cannot create", () => assertFails(create(as("m"), {})));
await t("W2 non-owner member cannot update", async () => { await seedPerson(); await assertFails(upd(as("m"), { archived: true, updatedAt: ts() })); });
await t("W3 outsider cannot create", () => assertFails(create(as("x"), {})));
await t("W4 outsider cannot read, list or query", async () => { await seedPerson(); await assertFails(getDoc(ref(as("x")))); await assertFails(getDocs(collection(as("x"), "organizations/o1/people"))); await assertFails(getDocs(query(collection(as("x"), "organizations/o1/people"), where("archived", "==", false)))); });
await t("W5 signed-out cannot read or create", async () => { await seedPerson(); await assertFails(getDoc(ref(anon()))); await assertFails(create(anon(), {})); });
await t("W6 another organization's owner cannot read, list or write here", async () => { await seedPerson(); await assertFails(getDoc(ref(as("c")))); await assertFails(getDocs(collection(as("c"), "organizations/o1/people"))); await assertFails(create(as("c"), {}, "p9")); await assertFails(upd(as("c"), { archived: true, updatedAt: ts() })); });
await t("W7 my own org's owner cannot write into another org's path", () => assertFails(create(as("a"), {}, "p1", "o2")));
await t("W8 nobody can delete, not even the owner", async () => { await seedPerson(); await assertFails(deleteDoc(ref(as("a")))); await assertFails(deleteDoc(ref(as("m")))); });
await t("W9 a person in an org that does not exist gets nothing", () => assertFails(create(as("a"), {}, "p1", "ghost")));

// ---------- bad input on create ----------
await t("B1 extra field", () => assertFails(create(as("a"), { notes: "peanut allergy" })));
await t("B2 each required field missing", async () => {
  for (const k of ["firstName", "lastName", "dateOfBirth", "contactFirstName", "contactLastName", "contactPhone", "archived", "createdAt", "updatedAt"]) {
    const db = as("a"); const data = omit(P(), k); const b = writeBatch(db); b.set(ref(db, "q" + k), data); b.set(rref(db, "q" + k), rosterOf(P())); await assertFails(b.commit());
  } });
await t("B3 names: empty, blank, 51 chars, number", async () => {
  for (const k of ["firstName", "lastName", "contactFirstName", "contactLastName"]) {
    for (const bad of ["", "   ", "x".repeat(51), 5, null]) await assertFails(create(as("a"), { [k]: bad }, "n" + k));
  } });
await t("B4 birth dates that must be refused", async () => {
  for (const bad of ["2020-02-30", "2019-02-29", "2020-13-01", "2020-00-10", "2020-04-31", "2999-01-01", "1899-12-31", "2020-1-1", "20200101", "2020/05/17", "2020-05-17T00:00", " 2020-05-17", 20200517, null]) {
    try { await assertFails(create(as("a"), { dateOfBirth: bad })); } catch (e) { throw new Error("accepted birth date " + JSON.stringify(bad)); }
  } });
await t("B5 tomorrow (UTC) is the future", () => { const d = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10); return assertFails(create(as("a"), { dateOfBirth: d })); });
await t("B6 phone numbers that must be refused", async () => {
  for (const bad of ["12069871243", "+1206987124", "+120698712431", "+10069871243", "+11069871243", "+4479", "+4479111234561234", "+0447911123456", "+1-206-987-1243", "+1 206 987 1243", "+1206abc1243", "+12069871243 ", " +12069871243", "", "++12069871243", "+", 12069871243, null]) {
    try { await assertFails(create(as("a"), { contactPhone: bad })); } catch (e) { throw new Error("accepted phone " + JSON.stringify(bad)); }
  } });
await t("B7 emails that must be refused", async () => {
  for (const bad of ["ab.co", "a@b", "a@@b.co", "a b@c.co", "@b.co", "a@.co", "a@b.", "a@b .co", "", " ", "a@b.co ", "x".repeat(250) + "@b.co", 5, null, ["a@b.co"]]) {
    try { await assertFails(create(as("a"), { contactEmail: bad })); } catch (e) { throw new Error("accepted email " + JSON.stringify(bad)); }
  } });
await t("B8 archived must be false on create, and a real boolean", async () => { await assertFails(create(as("a"), { archived: true })); await assertFails(create(as("a"), { archived: "false" })); await assertFails(create(as("a"), { archived: 0 })); });
await t("B9 client-chosen createdAt or updatedAt", async () => { await assertFails(create(as("a"), { createdAt: new Date() })); await assertFails(create(as("a"), { updatedAt: new Date() })); });
await t("B10 overwriting an existing person via set is judged as an update (createdAt would change)", async () => { await seedPerson(); await assertFails(create(as("a"), {})); });

// ---------- bad input on update ----------
await t("U1 update that removes a required field", async () => { await seedPerson(); await assertFails(upd(as("a"), { firstName: deleteField(), updatedAt: ts() })); });
await t("U2 update that adds an extra field", async () => { await seedPerson(); await assertFails(upd(as("a"), { notes: "x", updatedAt: ts() })); });
await t("U3 update that changes createdAt", async () => { await seedPerson(); await assertFails(upd(as("a"), { createdAt: ts(), updatedAt: ts() })); });
await t("U4 update without a server updatedAt", async () => { await seedPerson(); await assertFails(upd(as("a"), { archived: true })); await assertFails(upd(as("a"), { archived: true, updatedAt: new Date() })); });
await t("U5 update to an invalid value", async () => { await seedPerson(); for (const patch of [{ firstName: "" }, { dateOfBirth: "2999-01-01" }, { contactPhone: "123" }, { contactEmail: "nope" }, { archived: "yes" }]) await assertFails(upd(as("a"), { ...patch, updatedAt: ts() })); });
await t("U6 a stored record that is already invalid cannot be saved as-is (must be fixed in the same write)", async () => { await seedPerson({ contactPhone: "junk" }); await assertFails(upd(as("a"), { archived: true, updatedAt: ts() })); await assertSucceeds(upd(as("a"), { contactPhone: "+12069871243", archived: true, updatedAt: ts() })); });

// ---------- other things must still be as before ----------
await t("X1 other collections still denied", async () => { await assertFails(getDoc(doc(as("a"), "people/p1"))); await assertFails(setDoc(doc(as("a"), "people/p1"), P())); });
await t("X2 members and organization still cannot be changed by the owner", async () => { await assertFails(updateDoc(doc(as("a"), "organizations/o1"), { name: "New" })); await assertFails(updateDoc(doc(as("a"), "organizations/o1/members/a"), { role: "owner" })); });

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log("failed:", failures.join(" | "));
await env.cleanup();
process.exit(fail ? 1 : 0);
