// The browser-side pairing code (frontend/src/lib/pairing.ts and roster.ts) against the emulator with the REAL rules.
import { readFileSync } from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, disableNetwork, enableNetwork, getDoc, getDocs, setDoc } from "firebase/firestore";
import { CODE_ALPHABET, approveTablet, formatCode, isValidCode, makePairingCode, normalizeCode, parseTablet, requestPairingCode, revokeTablet } from "../../frontend/src/lib/pairing.ts";
import { parseRosterPerson } from "../../frontend/src/lib/roster.ts";

const [EMU_HOST, EMU_PORT_TEXT] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
let pass = 0, fail = 0; const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") { if (cond) { pass++; console.log("ok   ", name); } else { fail++; failures.push(name); console.log("FAIL ", name, detail); } }
const errCode = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e: any) { return e.code ?? String(e.message); } };

// ---------- pure functions ----------
const allBytes = Uint8Array.from({ length: 256 }, (_, i) => i);
const counts = new Map<string, number>();
for (let i = 0; i < 256; i += 8) for (const ch of makePairingCode((b) => { b.set(allBytes.slice(i, i + 8)); return b; })) counts.set(ch, (counts.get(ch) ?? 0) + 1);
check("L1 every byte value maps into the alphabet and every character is equally likely (no modulo bias)", counts.size === 32 && [...counts.values()].every((n) => n === 8), JSON.stringify([...counts]));
check("L2 the alphabet has 32 characters and none of the look-alikes 0 O 1 I", CODE_ALPHABET.length === 32 && !/[01OI]/.test(CODE_ALPHABET) && new Set(CODE_ALPHABET).size === 32);
const many = Array.from({ length: 5000 }, () => makePairingCode());
check("L3 5000 real codes: all valid, 8 long, practically all different", many.every(isValidCode) && new Set(many).size > 4990, `${new Set(many).size} unique`);
const normCases: [string, string, boolean][] = [["abcd-2345", "ABCD2345", true], [" abcd 2345 ", "ABCD2345", true], ["ABCD2345", "ABCD2345", true], ["abcd0345", "ABCD0345", false], ["ABCD234", "ABCD234", false], ["", "", false], ["ABCD-2345-6789", "ABCD23456789", false], ["ÄBCD2345", "ÄBCD2345", false]];
check("L4 normalizeCode / isValidCode", normCases.every(([i, n, v]) => normalizeCode(i) === n && isValidCode(normalizeCode(i)) === v), JSON.stringify(normCases.filter(([i, n, v]) => normalizeCode(i) !== n || isValidCode(normalizeCode(i)) !== v)));
check("L5 formatCode groups four and four", formatCode("ABCD2345") === "ABCD-2345");
check("L6 parseTablet keeps good records and drops damaged ones", parseTablet("k", { name: "Front", createdAt: { toDate: () => new Date(5) } }, false)?.pairedAt?.getTime() === 5 && parseTablet("k", {}, false) === null && parseTablet("k", { name: "" }, false) === null && parseTablet("k", { name: 5 }, false) === null && parseTablet("k", { name: "A", createdAt: 7 }, false)?.pairedAt === null);
check("L7 parseRosterPerson keeps good records and drops damaged ones", parseRosterPerson("p", { firstName: "Ada", lastInitial: "L", archived: false })?.firstName === "Ada" && parseRosterPerson("p", { firstName: "", lastInitial: "L", archived: false }) === null && parseRosterPerson("p", { firstName: "Ada", lastInitial: 1, archived: false }) === null && parseRosterPerson("p", { firstName: "Ada", lastInitial: "L" }) === null && parseRosterPerson("p", { firstName: "Ada", lastInitial: "L", archived: "no" }) === null);

// ---------- against the emulator with the real rules ----------
const env = await initializeTestEnvironment({ projectId: "demo-rules", firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8"), host: EMU_HOST, port: Number(EMU_PORT_TEXT) } });
await env.clearFirestore();
await env.withSecurityRulesDisabled(async (ctx) => {
  const d = ctx.firestore();
  await setDoc(doc(d, "organizations/o1"), { name: "Org", type: "childcare", modules: ["overview", "people"], ownerUid: "a", createdAt: new Date() });
  await setDoc(doc(d, "organizations/o1/members/a"), { role: "owner", createdAt: new Date() });
  await setDoc(doc(d, "organizations/o1/members/m"), { role: "member", createdAt: new Date() });
  await setDoc(doc(d, "organizations/o1/roster/p1"), { firstName: "Ada", lastInitial: "L", archived: false, updatedAt: new Date() });
});
const anon = (uid: string) => env.authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } }).firestore() as any;
const real = (uid: string) => env.authenticatedContext(uid).firestore() as any;
const ownerDb = real("a");

const tab = anon("k1");
const made = await requestPairingCode(tab, "k1");
const madeDoc = (await getDoc(doc(real("a"), "pairingCodes", made))).data();
check("E1 the tablet gets a code and its pairing document says whose it is", isValidCode(made) && madeDoc?.kioskUid === "k1" && !!madeDoc?.createdAt);

let calls = 0; const seq = [made, made, "ZZZZ2222"];
const retried = await requestPairingCode(anon("k2"), "k2", 5, () => seq[calls++]);
check("E2 a code that is already taken is skipped: a fresh one is used and the taken one is NOT overwritten", retried === "ZZZZ2222" && calls === 3 && (await getDoc(doc(real("a"), "pairingCodes", made))).data()?.kioskUid === "k1");
check("E3 if every attempt collides it gives up with app/pairing-failed", (await errCode(requestPairingCode(anon("k3"), "k3", 3, () => made))) === "app/pairing-failed");
let n = 0;
check("E4 a real signed-in person (not a tablet) cannot get a code: refused every time, then gives up", (await errCode(requestPairingCode(real("a"), "a", 2, () => (n++, "QQQQ3333")))) === "app/pairing-failed" && n === 2);

check("E5 pairing: malformed code and bad names are rejected before anything is sent", (await errCode(approveTablet(ownerDb, "a", "o1", "nope", "Front"))) === "app/invalid-code"
  && (await errCode(approveTablet(ownerDb, "a", "o1", made, "   "))) === "app/invalid-tablet-name" && (await errCode(approveTablet(ownerDb, "a", "o1", made, "x".repeat(41)))) === "app/invalid-tablet-name");
check("E6 a well-formed code nobody made says code-not-found", (await errCode(approveTablet(ownerDb, "a", "o1", "WWWW7777", "Front"))) === "app/code-not-found");
check("E7 a plain member (not owner) is refused with code-refused", (await errCode(approveTablet(real("m"), "m", "o1", formatCode(made).toLowerCase(), "Front"))) === "app/code-refused");
check("E8 the owner pairs it (typed in lower case with a dash)", (await errCode(approveTablet(ownerDb, "a", "o1", formatCode(made).toLowerCase(), "  Front desk  "))) === "ok");
const kd = (await getDoc(doc(ownerDb, "kiosks", "k1"))).data();
check("E9 the kiosk document is exactly orgId, trimmed name, code, createdAt, createdBy and the code is consumed", JSON.stringify(Object.keys(kd ?? {}).sort()) === JSON.stringify(["code", "createdAt", "createdBy", "name", "orgId"]) && kd?.name === "Front desk" && kd?.orgId === "o1" && kd?.createdBy === "a" && !(await getDoc(doc(ownerDb, "pairingCodes", made))).exists());
check("E10 using the same code again says code-not-found", (await errCode(approveTablet(ownerDb, "a", "o1", made, "Again"))) === "app/code-not-found");
check("E11 the paired tablet reads the roster of its organization", (await getDocs(collection(tab, "organizations/o1/roster"))).size === 1);

await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "pairingCodes", "PLDD2222"), { kioskUid: "k5", createdAt: new Date(Date.now() - 16 * 60_000) }));
check("E12 an expired code (16 minutes old) is refused with code-refused", (await errCode(approveTablet(ownerDb, "a", "o1", "PLDD2222", "Late"))) === "app/code-refused");

check("E13 revoking removes the tablet's access at once", (await errCode(revokeTablet(ownerDb, "k1"))) === "ok" && (await errCode(getDocs(collection(tab, "organizations/o1/roster")))) === "permission-denied");
check("E14 a plain member cannot revoke (permission-denied) and nothing changes", (await (async () => { await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "kiosks/k1"), { orgId: "o1", name: "T", code: "X", createdAt: new Date(), createdBy: "a" })); return errCode(revokeTablet(real("m"), "k1")); })()) === "permission-denied" && (await getDoc(doc(ownerDb, "kiosks", "k1"))).exists());

// offline: the owner's lookup cannot complete
const offlineOwner = real("a");
await disableNetwork(offlineOwner);
const t0 = Date.now();
const offlineResult = await errCode(approveTablet(offlineOwner, "a", "o1", "ZZZZ2222", "Offline"));
check("E15 offline: the owner's approval fails with an error (not a hang) in a few seconds", offlineResult !== "ok" && Date.now() - t0 < 16_000, `${offlineResult} after ${Date.now() - t0}ms`);
await enableNetwork(offlineOwner);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log("failed:", failures.join(" | "));
await env.cleanup();
process.exit(fail ? 1 : 0);
