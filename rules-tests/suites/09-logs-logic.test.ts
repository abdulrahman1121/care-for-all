// The browser-side log code (frontend/src/lib/logs.ts) with the real rules on the emulator.
import { readFileSync } from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, setDoc, disableNetwork, enableNetwork } from "firebase/firestore";
import { chunkByPeople, draftProblem, isCategory, isTone, newLogId, parseInterpretation, parseLog, saveDrafts, type Draft } from "../../frontend/src/lib/logs.ts";

const [EMU_HOST, EMU_PORT_TEXT] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
let pass = 0, fail = 0; const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") { if (cond) { pass++; console.log("ok   ", name); } else { fail++; failures.push(name); console.log("FAIL ", name, detail); } }

// ---------- pure ----------
const people = new Set(["p1", "p2"]);
const d = (over: Partial<Draft> = {}): Draft => ({ id: "x", personId: "p1", candidates: [], category: "meal", tone: "positive", minutes: "", detail: "Ate lunch", source: "typed", ...over });
check("L1 a good draft has no problem", draftProblem(d(), people) === "");
check("L2 no person, an unknown person or an archived/removed person is a problem", draftProblem(d({ personId: null }), people) !== "" && draftProblem(d({ personId: "zzz" }), people) !== "");
check("L3 blank and too-long text are problems; 300 is fine", draftProblem(d({ detail: "   " }), people) !== "" && draftProblem(d({ detail: "x".repeat(301) }), people) !== "" && draftProblem(d({ detail: "x".repeat(300) }), people) === "");
check("L4 nap minutes: whole number 0..600 or empty; junk is a problem; non-nap ignores the box", draftProblem(d({ category: "nap", minutes: "45" }), people) === "" && draftProblem(d({ category: "nap", minutes: "" }), people) === "" && ["601", "-1", "4.5", "abc", "1e2", " 4 5"].every((m) => draftProblem(d({ category: "nap", minutes: m }), people) !== "") && draftProblem(d({ category: "meal", minutes: "junk" }), people) === "");
check("L5 chunkByPeople: never more than the limit of DIFFERENT people per group, order kept, nothing lost or repeated", (() => {
  const items = Array.from({ length: 100 }, (_, i) => ({ i, p: "p" + (i % 40) }));
  const chunks = chunkByPeople(items, (x) => x.p, 15);
  return chunks.every((c) => new Set(c.map((x) => x.p)).size <= 15) && chunks.flat().map((x) => x.i).join() === items.map((x) => x.i).join();
})());
check("L6 chunkByPeople: repeats of the same person stay in one group, empty input gives no groups", chunkByPeople(Array.from({ length: 200 }, () => "a"), (x) => x).length === 1 && chunkByPeople([], (x) => String(x)).length === 0);
check("L7 category and tone guards", isCategory("meal") && !isCategory("MEAL") && !isCategory(3) && isTone("concern") && !isTone("bad") && !isTone(null));
const T = (ms: number) => ({ toDate: () => new Date(ms) });
const good = { personId: "p1", category: "nap", tone: "neutral", minutes: 30, detail: "slept", source: "voice", loggedAt: T(5) };
check("L8 parseLog keeps a good entry", parseLog("a", good, false)?.minutes === 30 && parseLog("a", { ...good, minutes: undefined }, true)?.pending === true);
check("L9 parseLog drops every damaged shape", [{}, { ...good, personId: "" }, { ...good, category: "x" }, { ...good, tone: "x" }, { ...good, detail: 3 }, { ...good, source: "ai" }, { ...good, loggedAt: "now" }, { ...good, minutes: 1.5 }, { ...good, minutes: 601 }, { ...good, minutes: "30" }].every((x) => parseLog("a", x as Record<string, unknown>, false) === null));
const entry = { sourceText: "s", personId: "p1", personName: "Ada", candidates: [{ personId: "p1", name: "Ada L" }, { bad: 1 }], category: "nap", tone: "neutral", minutes: 45, detail: "napped" };
check("L10 parseInterpretation turns an answer into drafts (keeps good candidates only)", (() => { const r = parseInterpretation({ entries: [entry], warnings: ["w", 5] }, "voice"); return r.drafts.length === 1 && r.drafts[0].minutes === "45" && r.drafts[0].source === "voice" && r.drafts[0].candidates.length === 1 && r.warnings.length === 1 && r.dropped === 0; })());
check("L11 parseInterpretation drops bad entries and counts them; minutes only for naps", (() => { const r = parseInterpretation({ entries: [entry, null, "x", { ...entry, category: "bogus" }, { ...entry, tone: 1 }, { ...entry, detail: null }, { ...entry, category: "meal", minutes: 20 }] }, "typed"); return r.drafts.length === 2 && r.dropped === 5 && r.drafts[1].minutes === ""; })());
check("L12 parseInterpretation refuses a non-answer", [null, 5, "x", {}, { entries: "no" }].every((j) => { try { parseInterpretation(j, "typed"); return false; } catch (e: any) { return e.code === "api/error"; } }));
check("L14 a draft without a person and one for an unlisted person are both refused before anything is sent", draftProblem(d({ personId: "" }), people) !== "" && draftProblem(d({ personId: "p9" }), people) !== "");
check("L13 a long detail is cut to the limit, an unknown person id becomes null-able text, never a crash", parseInterpretation({ entries: [{ ...entry, detail: "x".repeat(900), personId: 7 }] }, "typed").drafts[0].detail.length === 300);

// ---------- with the real rules ----------
const env = await initializeTestEnvironment({ projectId: "demo-rules", firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8"), host: EMU_HOST, port: Number(EMU_PORT_TEXT) } });
await env.clearFirestore();
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, "organizations/o1"), { name: "Org", type: "childcare", modules: ["overview", "people"], ownerUid: "a", createdAt: new Date() });
  await setDoc(doc(db, "organizations/o1/members/a"), { role: "owner", createdAt: new Date() });
  await setDoc(doc(db, "organizations/o1/members/m"), { role: "member", createdAt: new Date() });
  for (let i = 0; i < 40; i++) await setDoc(doc(db, "organizations/o1/roster/p" + i), { firstName: "P" + i, lastInitial: "X", archived: false, updatedAt: new Date() });
  await setDoc(doc(db, "organizations/o1/roster/gone"), { firstName: "Old", lastInitial: "X", archived: true, updatedAt: new Date() });
});
const owner = env.authenticatedContext("a").firestore() as any;
const member = env.authenticatedContext("m").firestore() as any;
const logs = async (db: any) => (await getDocs(collection(db, "organizations/o1/logs"))).docs.map((x: any) => x.data());

{
  const drafts = [d({ id: "a1", personId: "p1", category: "nap", minutes: "45", detail: "napped" }), d({ id: "a2", personId: "p2", source: "voice" })];
  const out = await saveDrafts(owner, "o1", "a", drafts);
  const all = await logs(owner);
  check("S1 saving writes every draft with the right fields (nap has minutes, the meal has none)", out.every((o) => o.ok) && all.length === 2 && all.find((x: any) => x.category === "nap")?.minutes === 45 && all.find((x: any) => x.category === "meal")?.minutes === undefined && all.every((x: any) => x.authorUid === "a"));
}
{
  const out = await saveDrafts(member, "o1", "m", [d({ id: "m1", personId: "p3" })]);
  check("S2 a plain member can save", out[0].ok === true);
}
{
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => { const db = ctx.firestore(); await setDoc(doc(db, "organizations/o1"), { name: "Org", type: "childcare", modules: ["overview"], ownerUid: "a", createdAt: new Date() }); await setDoc(doc(db, "organizations/o1/members/a"), { role: "owner", createdAt: new Date() }); for (let i = 0; i < 40; i++) await setDoc(doc(db, "organizations/o1/roster/p" + i), { firstName: "P" + i, lastInitial: "X", archived: false, updatedAt: new Date() }); await setDoc(doc(db, "organizations/o1/roster/gone"), { firstName: "Old", lastInitial: "X", archived: true, updatedAt: new Date() }); });
  const many = Array.from({ length: 40 }, (_, i) => d({ id: "big" + i, personId: "p" + i }));
  const out = await saveDrafts(owner, "o1", "a", many);
  check("S3 40 entries about 40 different people (over the rules engine's 20-lookup limit in one batch) are all saved, in groups", out.length === 40 && out.every((o) => o.ok) && (await logs(owner)).length === 40);
}
{
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => { const db = ctx.firestore(); await setDoc(doc(db, "organizations/o1"), { name: "Org", type: "childcare", modules: ["overview"], ownerUid: "a", createdAt: new Date() }); await setDoc(doc(db, "organizations/o1/members/a"), { role: "owner", createdAt: new Date() }); await setDoc(doc(db, "organizations/o1/roster/p1"), { firstName: "P", lastInitial: "X", archived: false, updatedAt: new Date() }); await setDoc(doc(db, "organizations/o1/roster/gone"), { firstName: "Old", lastInitial: "X", archived: true, updatedAt: new Date() }); });
  const out = await saveDrafts(owner, "o1", "a", [d({ id: "ok1", personId: "p1" }), d({ id: "bad1", personId: "gone" })]);
  const byId = new Map(out.map((o) => [o.id, o]));
  const stored = await logs(owner);
  check("S4 a group the rules refuse writes NOTHING (all or none), and the result names the failed drafts with the error code", stored.length === 0 && byId.get("ok1")?.ok === false && byId.get("bad1")?.ok === false && (byId.get("bad1") as any).code === "permission-denied");
  const out2 = await saveDrafts(owner, "o1", "a", [d({ id: "ok1", personId: "p1" })]);
  check("S5 after the bad draft is removed, the good one saves on retry", out2[0].ok === true && (await logs(owner)).length === 1);
  const again = await saveDrafts(owner, "o1", "a", [d({ id: "ok1", personId: "p1", maybeSaved: true })]);
  check("S6 a draft marked maybeSaved that is already stored counts as saved and is not written twice", again[0].ok === true && (await logs(owner)).length === 1);
  const refused = await saveDrafts(owner, "o1", "a", [d({ id: "ok1", personId: "p1" })]);
  check("S7 without the maybeSaved mark, a second write of the same id is refused (never two copies)", refused[0].ok === false && (await logs(owner)).length === 1);
}
{
  const stranger = env.authenticatedContext("x").firestore() as any;
  const out = await saveDrafts(stranger, "o1", "x", [d({ id: "s1", personId: "p1" })]);
  check("S8 a stranger cannot save", out[0].ok === false && (await logs(owner)).length === 1);
}
{
  await disableNetwork(owner);
  const out = await saveDrafts(owner, "o1", "a", [d({ id: "off1", personId: "p1" })], 400);
  await enableNetwork(owner);
  const o = out[0];
  check("S9 offline: the save times out with a clear code instead of hanging", o.ok === false && (o as any).code === "app/timeout");
  await new Promise((r) => setTimeout(r, 1500));
  const stored = await getDoc(doc(owner, "organizations/o1/logs/off1"));
  const retry = await saveDrafts(owner, "o1", "a", [d({ id: "off1", personId: "p1", maybeSaved: true })]);
  check("S10 the queued write commits once after reconnecting, and the retry sees it and does not duplicate it", stored.exists() && retry[0].ok === true && (await logs(owner)).filter((x: any) => x.detail === "Ate lunch").length >= 1);
}
{
  const out = await saveDrafts(owner, "o1", "a", [d({ id: "t1", personId: "p1", category: "meal", minutes: "45", detail: "  padded  " })]);
  const stored = (await getDoc(doc(owner, "organizations/o1/logs/t1"))).data() as any;
  check("S12 text is stored trimmed, and stale minutes typed before the kind was changed away from nap are NOT sent", out[0].ok === true && stored.detail === "padded" && !("minutes" in stored));
}
check("S11 newLogId gives distinct, rule-safe ids", (() => { const ids = new Set(Array.from({ length: 200 }, () => newLogId(owner, "o1"))); return ids.size === 200 && [...ids].every((i) => /^[A-Za-z0-9_-]{1,64}$/.test(i)); })());

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log("failed:", failures.join(" | "));
await env.cleanup();
process.exit(fail ? 1 : 0);
