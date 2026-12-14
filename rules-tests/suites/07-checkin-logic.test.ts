// The browser-side check-in code (frontend/src/lib/checkin.ts) with the real rules on the emulator.
process.env.TZ = "America/Los_Angeles"; // day boundaries are computed in the device's time zone; pick one with a clock change
import { readFileSync } from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, disableNetwork, enableNetwork, getDoc, getDocs, setDoc, deleteDoc, Timestamp } from "firebase/firestore";
import { compareEvents, formatTime, newEventId, parseCheckIn, presenceFrom, recordCheckIn, startOfLocalDay, type CheckInEvent } from "../../frontend/src/lib/checkin.ts";

const [EMU_HOST, EMU_PORT_TEXT] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
let pass = 0, fail = 0; const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") { if (cond) { pass++; console.log("ok   ", name); } else { fail++; failures.push(name); console.log("FAIL ", name, detail); } }
const errCode = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e: any) { return e.code ?? String(e.message); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- pure ----------
const T = (ms: number) => ({ toDate: () => new Date(ms) });
check("P1 parseCheckIn keeps a good event", parseCheckIn("e", { personId: "p", kind: "in", kioskId: "k", at: T(5), clientAt: T(4) }, false)?.at?.getTime() === 5);
const junk: Record<string, unknown>[] = [{}, { personId: "", kind: "in", kioskId: "k", clientAt: T(1) }, { personId: "p", kind: "IN", kioskId: "k", clientAt: T(1) }, { personId: "p", kind: "in", kioskId: 3, clientAt: T(1) }, { personId: "p", kind: "in", kioskId: "k" }, { personId: "p", kind: "in", kioskId: "k", clientAt: "now" }, { personId: 7, kind: "out", kioskId: "k", clientAt: T(1) }];
check("P2 parseCheckIn drops every damaged shape", junk.every((d) => parseCheckIn("e", d, false) === null));
check("P3 a pending event has no server time yet", parseCheckIn("e", { personId: "p", kind: "in", kioskId: "k", at: null, clientAt: T(9) }, true)?.at === null);

const ev = (id: string, personId: string, kind: "in" | "out", at: number | null, clientAt = at ?? 0, pending = false): CheckInEvent => ({ id, personId, kind, kioskId: "k", at: at === null ? null : new Date(at), clientAt: new Date(clientAt), pending });
check("P4 the last event decides, whatever order they arrive in", presenceFrom([ev("3", "a", "in", 300), ev("1", "a", "in", 100), ev("2", "a", "out", 200)]).get("a")?.state === "in" && presenceFrom([ev("2", "a", "out", 200), ev("1", "a", "in", 100)]).get("a")?.state === "out");
check("P5 duplicate taps are harmless (in, in stays in)", presenceFrom([ev("1", "a", "in", 100), ev("2", "a", "in", 110)]).get("a")?.state === "in");
check("P6 a person with no events is absent; people do not affect each other", !presenceFrom([ev("1", "a", "in", 1)]).has("b") && presenceFrom([ev("1", "a", "in", 1), ev("2", "b", "out", 2)]).get("a")?.state === "in");
check("P7 order is by the tap's own clock first, so an offline tap synced late still sorts where it happened", presenceFrom([ev("x", "a", "in", 9_000, 100), ev("y", "a", "out", 3_000, 200)]).get("a")?.state === "out" && presenceFrom([ev("x", "a", "in", 9_000, 300), ev("y", "a", "out", 3_000, 200)]).get("a")?.state === "in");
check("P8 equal device times fall back to the server time, then to the id, so every screen agrees", presenceFrom([ev("x", "a", "out", 500, 5), ev("y", "a", "in", 400, 5)]).get("a")?.state === "out" && presenceFrom([ev("b", "a", "out", 5, 5), ev("a", "a", "in", 5, 5)]).get("a")?.state === "out" && presenceFrom([ev("a", "a", "in", 5, 5), ev("b", "a", "out", 5, 5)]).get("a")?.state === "out");
check("P9 a pending event (no server time yet) is ordered by its device time, flagged, and 'since' is the tap time", (() => { const p = presenceFrom([ev("1", "a", "in", 100, 100), ev("2", "a", "out", null, 200, true)]).get("a"); return p?.state === "out" && p.pending && p.since.getTime() === 200; })());
const all = [ev("1", "a", "in", 100), ev("2", "a", "out", 200), ev("3", "a", "in", 300)];
check("P10 the input list is not modified", (() => { const copy = [...all]; presenceFrom(all); return all.every((e, i) => e === copy[i]); })());
check("P11 compareEvents is a consistent order (antisymmetric)", all.every((a) => all.every((b) => Math.sign(compareEvents(a, b)) === -Math.sign(compareEvents(b, a)))));
check("P12 startOfLocalDay: midnight in the device zone, also on the day the clocks change", (() => {
  const d1 = startOfLocalDay(new Date(2026, 5, 15, 23, 59, 59)); const d2 = startOfLocalDay(new Date(2026, 2, 8, 12, 0)); const d3 = startOfLocalDay(new Date(2026, 10, 1, 12, 0)); // 8 Mar 2026 and 1 Nov 2026 are US clock changes
  return d1.getHours() === 0 && d1.getDate() === 15 && d2.getHours() === 0 && d2.getDate() === 8 && d3.getHours() === 0 && d3.getDate() === 1;
})());
check("P13 formatTime gives a short time", /\d/.test(formatTime(new Date(2026, 0, 1, 8, 5))));

// ---------- with the real rules ----------
const env = await initializeTestEnvironment({ projectId: "demo-rules", firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8"), host: EMU_HOST, port: Number(EMU_PORT_TEXT) } });
await env.clearFirestore();
await env.withSecurityRulesDisabled(async (ctx) => {
  const d = ctx.firestore();
  await setDoc(doc(d, "organizations/o1"), { name: "Org", type: "childcare", modules: ["overview", "people"], ownerUid: "a", createdAt: new Date() });
  await setDoc(doc(d, "organizations/o1/members/a"), { role: "owner", createdAt: new Date() });
  await setDoc(doc(d, "organizations/o1/members/m"), { role: "member", createdAt: new Date() });
  await setDoc(doc(d, "organizations/o1/roster/p1"), { firstName: "Ada", lastInitial: "L", archived: false, updatedAt: new Date() });
  await setDoc(doc(d, "organizations/o1/roster/p2"), { firstName: "Zed", lastInitial: "Q", archived: true, updatedAt: new Date() });
  await setDoc(doc(d, "kiosks/k1"), { orgId: "o1", name: "Front", code: "ABCD2345", createdAt: new Date(), createdBy: "a" });
});
const tablet = env.authenticatedContext("k1", { firebase: { sign_in_provider: "anonymous" } }).firestore() as any;
const owner = env.authenticatedContext("a").firestore() as any;
const member = env.authenticatedContext("m").firestore() as any;
const count = async () => (await getDocs(collection(owner, "organizations/o1/checkins"))).size;

const id1 = newEventId(tablet, "o1");
check("E1 newEventId makes a plain id the rules accept (20 characters, A-Z a-z 0-9)", /^[A-Za-z0-9]{20}$/.test(id1));
check("E2 the tablet records a check-in", (await errCode(recordCheckIn(tablet, "o1", { id: id1, personId: "p1", kind: "in", writerUid: "k1" }))) === "ok" && (await count()) === 1);
const stored = (await getDoc(doc(owner, "organizations/o1/checkins", id1))).data()!;
check("E3 the stored event has exactly the five fields, the tablet as writer, a server time and the tablet's own time", JSON.stringify(Object.keys(stored).sort()) === JSON.stringify(["at", "clientAt", "kind", "kioskId", "personId"]) && stored.kioskId === "k1" && stored.at instanceof Timestamp && Math.abs(stored.at.toMillis() - stored.clientAt.toMillis()) < 5000);
check("E4 a retry with the SAME id is refused and still exactly one event exists", (await errCode(recordCheckIn(tablet, "o1", { id: id1, personId: "p1", kind: "in", writerUid: "k1" }))) === "permission-denied" && (await count()) === 1);
check("E5 the owner can record one (as themselves); a plain member cannot", (await errCode(recordCheckIn(owner, "o1", { id: newEventId(owner, "o1"), personId: "p1", kind: "out", writerUid: "a" }, 15000))) === "ok" && (await errCode(recordCheckIn(member, "o1", { id: newEventId(member, "o1"), personId: "p1", kind: "in", writerUid: "m" }))) === "permission-denied");
check("E6 an archived person and an unknown person cannot be checked in", (await errCode(recordCheckIn(tablet, "o1", { id: newEventId(tablet, "o1"), personId: "p2", kind: "in", writerUid: "k1" }))) === "permission-denied" && (await errCode(recordCheckIn(tablet, "o1", { id: newEventId(tablet, "o1"), personId: "nobody", kind: "in", writerUid: "k1" }))) === "permission-denied");
check("E7 claiming to be another device is refused", (await errCode(recordCheckIn(tablet, "o1", { id: newEventId(tablet, "o1"), personId: "p1", kind: "in", writerUid: "k2" }))) === "permission-denied");
const before = await count();

// offline: the tap is kept on the device, never "fails", and is sent when the connection returns (exactly once)
await disableNetwork(tablet);
const offlineId = newEventId(tablet, "o1");
let settled: string | null = null;
const offlineWrite = recordCheckIn(tablet, "o1", { id: offlineId, personId: "p1", kind: "out", writerUid: "k1" }).then(() => (settled = "ok"), (e: any) => (settled = e.code));
await sleep(700);
check("O1 offline: the write is still waiting (no error, no false success) and nothing reached the server", settled === null && (await count()) === before);
await enableNetwork(tablet);
await Promise.race([offlineWrite, sleep(5000)]);
check("O2 after reconnecting it is stored exactly once, with a server time later than the tap's own clock reading", settled === "ok" && (await count()) === before + 1 && (() => true)());
const lateEvent = (await getDoc(doc(owner, "organizations/o1/checkins", offlineId))).data()!;
check("O3 the server time is the SYNC time, the tablet's clock reading keeps when the tap happened", lateEvent.at.toMillis() >= lateEvent.clientAt.toMillis() + 600, `${lateEvent.at.toMillis() - lateEvent.clientAt.toMillis()} ms apart`);

// offline, then the owner removes the tablet: the queued tap must be rejected, loudly, and nothing is stored
await disableNetwork(tablet);
const doomedId = newEventId(tablet, "o1");
let doomed: string | null = null;
const doomedWrite = recordCheckIn(tablet, "o1", { id: doomedId, personId: "p1", kind: "in", writerUid: "k1" }).then(() => (doomed = "ok"), (e: any) => (doomed = e.code));
await sleep(300);
await env.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), "kiosks/k1")));
await enableNetwork(tablet);
await Promise.race([doomedWrite, sleep(5000)]);
check("O4 a tap queued while offline is REJECTED (permission-denied) if the tablet was removed meanwhile, and nothing is stored", doomed === "permission-denied" && !(await getDoc(doc(owner, "organizations/o1/checkins", doomedId))).exists());

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log("failed:", failures.join(" | "));
await env.cleanup();
process.exit(fail ? 1 : 0);
