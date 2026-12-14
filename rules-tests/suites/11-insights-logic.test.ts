// The Patterns screen's data code (frontend/src/lib/insights.ts). No emulator needed.
import { DISCLAIMER_FALLBACK, groupByPerson, parseInsights, patternsErrorMessage, browserTimeZone, KIND_LABEL } from "../../frontend/src/lib/insights.ts";

import { readFileSync } from "node:fs";
let pass = 0, fail = 0; const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") { if (cond) { pass++; console.log("ok   ", name); } else { fail++; failures.push(name); console.log("FAIL ", name, detail); } }
const throwsCode = (f: () => unknown, code: string) => { try { f(); return false; } catch (e: any) { return e.code === code; } };

const obs = (over: Record<string, unknown> = {}) => ({ personId: "p1", personName: "Noah B", kind: "concern_increase", title: "More concerning notes than usual", detail: "4 concerning notes ... This is an observation, not a conclusion.", evidence: { a: 1 }, windowStart: "2026-12-08T00:00:00Z", windowEnd: "2026-12-14T12:00:00Z", ...over });
const good = (over: Record<string, unknown> = {}) => ({ generatedAt: "x", timezone: "UTC", disclaimer: "Not diagnoses.", coverage: { peopleConsidered: 5, peopleWithEnoughHistory: 3 }, truncated: false, skippedDocuments: 2, observations: [obs()], ...over });

{ const r = parseInsights(good());
  check("I1 a good answer is read in full", r.observations.length === 1 && r.observations[0].kind === "concern_increase" && r.disclaimer === "Not diagnoses." && r.peopleConsidered === 5 && r.peopleWithEnoughHistory === 3 && r.skipped === 2 && r.truncated === false && r.observations[0].windowStart instanceof Date); }
check("I2 an answer that is not an object with an observations list is refused as api/error", [null, undefined, 5, "x", [], {}, { observations: "no" }, { observations: {} }].every((j) => throwsCode(() => parseInsights(j), "api/error")));
{ const r = parseInsights(good({ observations: [obs(), null, "x", 7, obs({ kind: "diagnosis_guess" }), obs({ kind: "constructor" }), obs({ kind: 5 }), obs({ title: "" }), obs({ detail: "" }), obs({ personId: 1 }), obs({ personName: null }), obs({ detail: 3 })] }));
  check("I3 every damaged or unknown observation is dropped and counted (an unknown kind is never shown), never a crash", r.observations.length === 1 && r.skipped === 2 + 11, JSON.stringify({ n: r.observations.length, s: r.skipped })); }
check("I4 'constructor', 'toString' and '__proto__' are not kinds", ["constructor", "toString", "__proto__", "hasOwnProperty"].every((k) => parseInsights(good({ observations: [obs({ kind: k })] })).observations.length === 0));
{ const r = parseInsights(good({ disclaimer: "   " })); const r2 = parseInsights(good({ disclaimer: 5 })); const r3 = parseInsights({ observations: [] });
  check("I5 a missing or blank disclaimer falls back to the built-in one; a missing coverage becomes zeros", r.disclaimer === DISCLAIMER_FALLBACK && r2.disclaimer === DISCLAIMER_FALLBACK && r3.disclaimer === DISCLAIMER_FALLBACK && r3.peopleConsidered === 0 && r3.peopleWithEnoughHistory === 0 && r3.truncated === false && r3.skipped === 0); }
{ const r = parseInsights(good({ coverage: { peopleConsidered: -1, peopleWithEnoughHistory: 1.5 }, skippedDocuments: "many", truncated: "yes" }));
  check("I6 nonsense counts become 0 and only a real true means truncated", r.peopleConsidered === 0 && r.peopleWithEnoughHistory === 0 && r.skipped === 0 && r.truncated === false); }
{ const r = parseInsights(good({ observations: [obs({ windowStart: "not a date", windowEnd: 7 })] }));
  check("I7 unreadable dates become null (the screen then shows no date line) and the observation is kept", r.observations.length === 1 && r.observations[0].windowStart === null && r.observations[0].windowEnd === null); }
{ const list = [obs({ personId: "a", personName: "A", kind: "concern_increase" }), obs({ personId: "a", personName: "A", kind: "nap_shorter" }), obs({ personId: "b", personName: "B", kind: "attendance_drop" })];
  const g = groupByPerson(parseInsights(good({ observations: list })).observations);
  check("I8 grouping keeps the backend's order and puts each person's observations together", g.length === 2 && g[0].personId === "a" && g[0].items.length === 2 && g[1].personId === "b" && groupByPerson([]).length === 0); }
check("I9 every kind has a label; the labels name no illness", Object.values(KIND_LABEL).length === 3 && Object.values(KIND_LABEL).every((l) => !/diagnos|disorder|autis|adhd|illness|disease|abuse|depress/i.test(l)));
check("I10 error messages: each api code has its own sentence about patterns; the rest falls back", ["api/not-configured", "api/unreachable", "api/timeout", "api/bad-request", "api/unavailable", "api/error"].every((c) => patternsErrorMessage({ code: c }).length > 20 && !/note assistant/i.test(patternsErrorMessage({ code: c }))) && patternsErrorMessage({ code: "api/unauthorized" }).length > 10 && patternsErrorMessage(null).length > 10 && patternsErrorMessage({ code: "api/forbidden" }).length > 10);
check("I11 the browser time zone is a non-empty string", typeof browserTimeZone() === "string" && browserTimeZone().length > 0);

// Drift guard: the module ids exist in the browser registry and in the security rules; they must be the same list.
{ const src = readFileSync(new URL("../../frontend/src/data/modules.ts", import.meta.url), "utf8");
  const registry = src.slice(src.indexOf("export const moduleRegistry"), src.indexOf("} satisfies Record<string, ModuleDef>"));
  const ids = [...registry.matchAll(/^  (\w+): \{/gm)].map((m) => m[1]).sort();
  const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  const allowed = [...(rules.match(/modules\.hasOnly\(\[([^\]]*)\]\)/)?.[1] ?? "").matchAll(/'(\w+)'/g)].map((m) => m[1]).sort();
  check("I12 the module ids in modules.ts and in firestore.rules are the same list", ids.length >= 5 && JSON.stringify(ids) === JSON.stringify(allowed), JSON.stringify({ ids, allowed })); }

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log("failed:", failures.join(" | "));
process.exit(fail ? 1 : 0);
