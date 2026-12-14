// The browser-speech wrapper (frontend/src/lib/dictation.ts) driven by a fake recognizer. No emulator needed.
import { appendSpoken, dictationErrorMessage, dictationLanguage, findRecognition, startDictation, type RecognitionLike, type RecognitionEvent } from "../../frontend/src/lib/dictation.ts";

let pass = 0, fail = 0; const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") { if (cond) { pass++; console.log("ok   ", name); } else { fail++; failures.push(name); console.log("FAIL ", name, detail); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Fake implements RecognitionLike {
  static last: Fake; static throwOnConstruct = false; static throwOnStart = false;
  continuous = false; interimResults = false; lang = "";
  onresult: RecognitionLike["onresult"] = null; onerror: RecognitionLike["onerror"] = null; onend: RecognitionLike["onend"] = null;
  started = false; stopped = false;
  constructor() { if (Fake.throwOnConstruct) throw new Error("not allowed"); Fake.last = this; }
  start() { if (Fake.throwOnStart) throw new Error("already started"); this.started = true; }
  stop() { this.stopped = true; }
  abort() {}
  say(parts: { t: string; final: boolean }[], at = 0) {
    const results: Record<number, { isFinal: boolean; 0: { transcript: string } }> & { length: number } = { length: parts.length };
    parts.forEach((p, i) => { results[i] = { isFinal: p.final, 0: { transcript: p.t } }; });
    this.onresult?.({ resultIndex: at, results } as RecognitionEvent);
  }
}
const record = () => { const log = { finals: [] as string[], interims: [] as string[], ends: [] as string[] }; return { log, h: { onFinal: (t: string) => log.finals.push(t), onInterim: (t: string) => log.interims.push(t), onEnd: (e: string) => log.ends.push(e) } }; };

check("D1 findRecognition finds the standard or the prefixed constructor, or null", findRecognition({ SpeechRecognition: Fake }) === Fake && findRecognition({ webkitSpeechRecognition: Fake }) === Fake && findRecognition({}) === null && findRecognition(undefined) !== undefined);
check("D2 language: the browser's English is kept, anything else becomes en-US (the interpreter is English only)", dictationLanguage("en-GB") === "en-GB" && dictationLanguage("en") === "en" && dictationLanguage("fr-FR") === "en-US" && dictationLanguage(undefined) === "en-US" && dictationLanguage("english") === "en-US");
check("D3 every known error code has a message, 'aborted' is silent, unknown codes still get one", ["not-allowed", "service-not-allowed", "audio-capture", "network", "no-speech", "language-not-supported", "weird"].every((c) => dictationErrorMessage(c).length > 10) && dictationErrorMessage("aborted") === "");
check("D4 appendSpoken joins with one space, collapses whitespace, ignores empty speech", appendSpoken("Ada ate", " lunch  today ", 100).text === "Ada ate lunch today" && appendSpoken("", "hello", 100).text === "hello" && appendSpoken("a ", "b", 100).text === "a b" && appendSpoken("abc", "   ", 100).text === "abc" && appendSpoken("x\n", "y", 100).text === "x\ny");
check("D5 appendSpoken never passes the limit and says it cut", (() => { const r = appendSpoken("a".repeat(95), "bbbbbbbbbb", 100); return r.text.length === 100 && r.cut; })() && appendSpoken("abc", "de", 100).cut === false);

{ const { log, h } = record(); const d = startDictation(Fake, h, "en-US"); const f = Fake.last;
  check("D6 the session is configured: continuous, interim results, the language, started", f.continuous && f.interimResults && f.lang === "en-US" && f.started);
  f.say([{ t: "Ada ate", final: false }]);
  f.say([{ t: "Ada ate lunch", final: true }]);
  f.say([{ t: "Ada ate lunch", final: true }, { t: " and napped", final: false }], 1);
  check("D7 interim text is shown, final phrases are delivered once each, and only new results are read (resultIndex)", log.finals.join("|") === "Ada ate lunch" && JSON.stringify(log.interims) === JSON.stringify(["Ada ate", "", " and napped"]), JSON.stringify(log));
  f.onend?.();
  check("D8 a normal end reports no error, exactly once, and clears the interim line", log.ends.length === 1 && log.ends[0] === "" && log.interims[log.interims.length - 1] === "");
  f.onend?.(); f.onerror?.({ error: "network" }); f.say([{ t: "late", final: true }]);
  check("D9 anything after the session has ended is ignored (no second end, no late phrase)", log.ends.length === 1 && log.finals.length === 1);
  void d; }

{ const { log, h } = record(); startDictation(Fake, h, "en-US"); const f = Fake.last;
  f.onerror?.({ error: "not-allowed" }); f.onend?.();
  check("D10 a blocked microphone ends the session once with the right message (error arrives before end)", log.ends.length === 1 && log.ends[0] === dictationErrorMessage("not-allowed")); }

{ const { log, h } = record(); startDictation(Fake, h, "en-US"); const f = Fake.last;
  f.onerror?.({ error: "no-speech" }); f.onerror?.({ error: "network" }); f.onend?.();
  check("D11 the last error wins and is reported once", log.ends.length === 1 && log.ends[0] === dictationErrorMessage("network")); }

{ const { log, h } = record(); const d = startDictation(Fake, h, "en-US"); const f = Fake.last;
  d.stop(); f.say([{ t: "and the last words", final: true }]); f.onend?.();
  check("D12 stop() asks the browser to stop, and the phrase being finished is still kept", f.stopped && log.finals.join() === "and the last words" && log.ends.length === 1 && log.ends[0] === ""); }

{ const { log, h } = record(); const d = startDictation(Fake, h, "en-US"); d.stop(); await sleep(1700);
  check("D13 if the browser never sends 'end' after stop(), the screen is released anyway (once)", log.ends.length === 1); Fake.last.onend?.(); check("D14 ...and a late 'end' does not report twice", log.ends.length === 1); }

{ const { log, h } = record(); const d = startDictation(Fake, h, "en-US"); const f = Fake.last; d.stop(); f.onend?.(); d.stop(); await sleep(1700);
  check("D15 stopping twice is harmless", log.ends.length === 1); }

{ Fake.throwOnStart = true; const { log, h } = record(); startDictation(Fake, h, "en-US"); Fake.throwOnStart = false;
  check("D16 a browser that refuses to start is reported through onEnd, never thrown", log.ends.length === 1 && log.ends[0].length > 10); }
{ Fake.throwOnConstruct = true; const { log, h } = record(); const d = startDictation(Fake, h, "en-US"); Fake.throwOnConstruct = false; d.stop();
  check("D17 a constructor that throws is reported through onEnd and the returned handle is safe to use", log.ends.length === 1 && log.ends[0].length > 10); }

{ const { log, h } = record(); startDictation(Fake, h, "en-US"); const f = Fake.last;
  f.onresult?.({ resultIndex: 0, results: { length: 3, 0: undefined as never, 1: { isFinal: true, 0: undefined as never }, 2: { isFinal: true, 0: { transcript: "ok" } } } } as RecognitionEvent);
  check("D18 empty or damaged results from the browser are skipped without a crash", log.finals.join("|") === "|ok", JSON.stringify(log)); }

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log("failed:", failures.join(" | "));
process.exit(fail ? 1 : 0);
