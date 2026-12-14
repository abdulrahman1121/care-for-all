import { useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/AuthContext.tsx";
import { authErrorMessage } from "../lib/authErrors.ts";
import { callApi } from "../lib/api.ts";
import { appendSpoken, dictationLanguage, findRecognition, startDictation, type Dictation } from "../lib/dictation.ts";
import { formatTime } from "../lib/checkin.ts";
import { firebase } from "../lib/firebase.ts";
import {
  CATEGORY_LABEL, DETAIL_MAX, LOG_CATEGORIES, LOG_TONES, NOTE_MAX, TONE_LABEL, draftProblem, newLogId, parseInterpretation, saveDrafts,
  type Draft, type LogCategory, type LogSource, type LogTone,
} from "../lib/logs.ts";
import type { RosterPerson } from "../lib/roster.ts";
import { useRecentLogs } from "../lib/useRecentLogs.ts";
import { useRoster } from "../lib/useRoster.ts";

/*
  The Daily log module. Two ways in, one way out:
    1. Type a note ("Emma ate all her lunch and napped for 45 minutes") and press Interpret: the backend proposes
       entries; OR add an entry by hand (this works even when the backend is down).
    2. Every proposed entry is shown for the staff member to fix (person, category, tone, minutes, text).
    3. Only when they press Save are the entries written to Firestore, straight from the browser under the security rules.
  The backend never saves anything, and nothing is saved without being looked at.
*/
const CONSENT_KEY = "careforall:dictation-ok";

export default function DailyLog() {
  const { user, organization } = useAuth();
  const orgId = organization?.id;
  const db = firebase?.db;
  const roster = useRoster(db, orgId);
  const recent = useRecentLogs(db, orgId);
  const [note, setNote] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [interpreting, setInterpreting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [showProblems, setShowProblems] = useState(false);
  const noteSource = useRef<LogSource>("typed");
  // Dictation: the browser's speech service (see lib/dictation.ts). `consent` is asked once per browser session.
  const Recognition = useRef(findRecognition()).current;
  const [listening, setListening] = useState(false);
  const [hearing, setHearing] = useState("");
  const [askConsent, setAskConsent] = useState(false);
  const [consent, setConsent] = useState(() => { try { return sessionStorage.getItem(CONSENT_KEY) === "yes"; } catch { return false; } });
  const dictation = useRef<Dictation | null>(null);
  useEffect(() => () => dictation.current?.stop(), []); // leaving the page ends dictation

  if (!db || !orgId || !user) return <p className="text-lg">This isn't available right now. Please try again later.</p>;
  const orgDb = db;
  const org = orgId;
  const uid = user.uid;
  const people = roster.people;
  const activeIds = new Set(people.map((person) => person.id));
  const nameOf = (personId: string) => {
    const person = people.find((p) => p.id === personId);
    return person ? `${person.firstName} ${person.lastInitial}` : "Someone no longer on the roster";
  };

  function beginDictation() {
    if (!Recognition) return;
    setMessage("");
    setListening(true);
    dictation.current = startDictation(
      Recognition,
      {
        onFinal: (spoken) => {
          noteSource.current = "voice";
          setNote((current) => {
            const next = appendSpoken(current, spoken, NOTE_MAX);
            if (next.cut) setMessage("The note reached its length limit, so the rest was left out.");
            return next.text;
          });
        },
        onInterim: setHearing,
        onEnd: (error) => { setListening(false); setHearing(""); dictation.current = null; if (error) setMessage(error); },
      },
      dictationLanguage(navigator.language),
    );
  }
  function toggleDictation() {
    if (listening) { dictation.current?.stop(); return; }
    if (!Recognition || interpreting || saving) return;
    if (consent) beginDictation();
    else setAskConsent(true);
  }
  function agree() {
    try { sessionStorage.setItem(CONSENT_KEY, "yes"); } catch { /* private mode: we will simply ask again next time */ }
    setConsent(true);
    setAskConsent(false);
    beginDictation();
  }

  async function interpret() {
    if (interpreting || saving) return;
    dictation.current?.stop();
    const text = note.trim();
    if (text.length === 0) { setMessage("Type or dictate a note first."); return; }
    setInterpreting(true);
    setMessage("");
    setWarnings([]);
    try {
      const json = await callApi("/api/logs/parse", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      const parsed = parseInterpretation(json, noteSource.current);
      const added = parsed.drafts.map((draft): Draft => ({ ...draft, id: newLogId(orgDb, org), personId: draft.personId && activeIds.has(draft.personId) ? draft.personId : null }));
      setDrafts((current) => [...current, ...added]);
      const notes = [...parsed.warnings];
      if (parsed.dropped > 0) notes.push(`${parsed.dropped} proposed ${parsed.dropped === 1 ? "entry" : "entries"} couldn't be read and ${parsed.dropped === 1 ? "was" : "were"} skipped.`);
      if (added.length === 0) notes.push("No entries were found in that note. You can add one by hand below.");
      setWarnings(notes);
      if (added.length > 0) { setNote(""); noteSource.current = "typed"; }
    } catch (error: unknown) {
      setMessage(authErrorMessage(error));
    } finally {
      setInterpreting(false);
    }
  }

  function addBlank() {
    setDrafts((current) => [...current, { id: newLogId(orgDb, org), personId: null, candidates: [], category: "note", tone: "neutral", minutes: "", detail: "", source: "manual" }]);
    setMessage("");
  }
  function change(id: string, patch: Partial<Draft>) {
    setDrafts((current) => current.map((draft) => (draft.id === id ? { ...draft, ...patch, error: undefined } : draft)));
  }
  function remove(id: string) {
    setDrafts((current) => current.filter((draft) => draft.id !== id));
  }

  async function save() {
    if (saving || drafts.length === 0) return;
    setShowProblems(true);
    if (drafts.some((draft) => draftProblem(draft, activeIds) !== "")) { setMessage(authErrorMessage({ code: "app/invalid-draft" })); return; }
    setSaving(true);
    setMessage("");
    try {
      const outcomes = await saveDrafts(orgDb, org, uid, drafts);
      const failed = new Map(outcomes.flatMap((o) => (o.ok ? [] : [[o.id, o.code] as const])));
      setDrafts((current) =>
        current.flatMap((draft) => {
          if (!failed.has(draft.id)) return [];
          const code = failed.get(draft.id) ?? "";
          const unknown = code === "app/timeout" || code === "" || code === "unavailable";
          return [{ ...draft, maybeSaved: draft.maybeSaved || unknown, error: authErrorMessage({ code: code || "app/timeout" }) }];
        }),
      );
      if (failed.size === 0) { setShowProblems(false); setMessage(`Saved ${outcomes.length} ${outcomes.length === 1 ? "entry" : "entries"}.`); }
      else setMessage(`${outcomes.length - failed.size} saved, ${failed.size} not saved. The ones left below were not saved; fix them or press Save again.`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="log-heading" className="space-y-8">
      <div>
        <h2 id="log-heading" className="text-2xl font-extrabold tracking-tight">Daily log</h2>
        <p className="mt-1 text-lg text-ink/80">Write what happened. We'll suggest entries; you check them before anything is saved.</p>
      </div>

      <div className="space-y-3">
        <label htmlFor="note" className="block text-lg font-bold">Your note</label>
        <textarea
          id="note"
          value={note}
          onChange={(event) => { setNote(event.target.value); if (event.target.value === "") noteSource.current = "typed"; }}
          maxLength={NOTE_MAX}
          rows={4}
          placeholder="For example: Emma ate all her lunch and napped for 45 minutes. Noah was upset at drop-off."
          className="w-full rounded-xl border border-line bg-white p-3 text-lg"
        />
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={interpret} disabled={interpreting || saving || note.trim() === ""} className="rounded-xl bg-accent px-5 py-3 text-lg font-bold text-accent-on disabled:opacity-50">
            {interpreting ? "Reading your note…" : "Interpret"}
          </button>
          {Recognition && (
            <button type="button" onClick={toggleDictation} disabled={interpreting || saving} aria-pressed={listening} className="rounded-xl border border-line px-5 py-3 text-lg font-bold aria-pressed:bg-ink aria-pressed:text-paper">
              {listening ? "Stop dictating" : "Dictate"}
            </button>
          )}
          <button type="button" onClick={addBlank} disabled={saving} className="rounded-xl border border-line px-5 py-3 text-lg font-bold">Add an entry by hand</button>
          <span className="text-base text-ink/70">{note.length} / {NOTE_MAX}</span>
        </div>
      </div>

      {!Recognition && <p className="text-base text-ink/70">Dictation isn't available in this browser. Chrome, Edge and Safari have it. You can still type.</p>}
      {askConsent && (
        <div role="dialog" aria-labelledby="consent-heading" className="space-y-3 rounded-xl border border-line bg-accent-tint p-4">
          <h3 id="consent-heading" className="text-lg font-extrabold">Before you dictate</h3>
          <p className="text-lg">Dictation uses your browser's speech service, which turns your voice into text. In most browsers your voice is sent to the browser maker's servers (Google for Chrome, Apple for Safari) to do that. CareForAll never receives or stores your voice, only the text, which you can read and change before anything is saved. If you say children's names, they go through that service too.</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={agree} className="rounded-xl bg-accent px-5 py-3 text-lg font-bold text-accent-on">I understand, start dictating</button>
            <button type="button" onClick={() => setAskConsent(false)} className="rounded-xl border border-line px-5 py-3 text-lg font-bold">Cancel, I'll type</button>
          </div>
        </div>
      )}
      {listening && <p role="status" className="text-lg font-semibold">Listening… {hearing && <span className="font-normal text-ink/70">{hearing}</span>}</p>}
      <p role="status" aria-live="polite" className="min-h-6 text-lg font-semibold">{message}</p>
      {warnings.length > 0 && (
        <ul className="list-disc space-y-1 pl-6 text-lg">
          {warnings.map((warning) => <li key={warning}>{warning}</li>)}
        </ul>
      )}
      {roster.status === "error" && <p className="text-lg text-red-700">We couldn't load your list of people. {roster.error}</p>}
      {roster.status === "ready" && people.length === 0 && <p className="text-lg">Add someone under People first. Entries are always about one person.</p>}

      {drafts.length > 0 && (
        <div className="space-y-4">
          <h3 className="text-xl font-extrabold">Check these before saving</h3>
          <ul className="space-y-4">
            {drafts.map((draft) => (
              <DraftCard key={draft.id} draft={draft} people={people} problem={showProblems ? draftProblem(draft, activeIds) : ""} disabled={saving} onChange={change} onRemove={remove} />
            ))}
          </ul>
          <button type="button" onClick={save} disabled={saving} className="rounded-xl bg-accent px-6 py-3 text-lg font-bold text-accent-on disabled:opacity-50">
            {saving ? "Saving…" : `Save ${drafts.length} ${drafts.length === 1 ? "entry" : "entries"}`}
          </button>
        </div>
      )}

      <div className="space-y-3">
        <h3 className="text-xl font-extrabold">Recent entries</h3>
        {recent.status === "error" && <p className="text-lg text-red-700">We couldn't load recent entries. {recent.error}</p>}
        {recent.status === "loading" && <p className="text-lg">Loading…</p>}
        {recent.status === "ready" && recent.entries.length === 0 && <p className="text-lg">Nothing logged yet.</p>}
        {recent.skipped > 0 && <p className="text-base text-ink/70">{recent.skipped} {recent.skipped === 1 ? "record" : "records"} couldn't be read.</p>}
        <ul className="divide-y divide-line rounded-xl border border-line bg-white">
          {recent.entries.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-3 text-lg">
              <span className="font-bold">{nameOf(entry.personId)}</span>
              <span className="rounded-full bg-accent-tint px-2 py-0.5 text-base text-accent-deep">{CATEGORY_LABEL[entry.category]}{entry.minutes !== null ? `, ${entry.minutes} min` : ""}</span>
              {entry.tone === "concern" && <span className="text-base font-semibold text-amber-800">Worth watching</span>}
              <span>{entry.detail}</span>
              <span className="ml-auto text-base text-ink/70">{formatTime(entry.loggedAt)}{entry.pending ? " · saving…" : ""}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

interface CardProps {
  draft: Draft;
  people: RosterPerson[];
  problem: string;
  disabled: boolean;
  onChange: (id: string, patch: Partial<Draft>) => void;
  onRemove: (id: string) => void;
}

function DraftCard({ draft, people, problem, disabled, onChange, onRemove }: CardProps) {
  const field = "rounded-lg border border-line bg-white p-2 text-lg";
  const ambiguous = draft.personId === null && draft.candidates.length > 1;
  return (
    <li className="space-y-3 rounded-xl border border-line bg-white p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-base font-bold">
          Who
          <select value={draft.personId ?? ""} onChange={(e) => onChange(draft.id, { personId: e.target.value || null })} disabled={disabled} className={`${field} mt-1 block w-full`}>
            <option value="">Choose…</option>
            {people.map((person) => <option key={person.id} value={person.id}>{person.firstName} {person.lastInitial}</option>)}
          </select>
        </label>
        <label className="block text-base font-bold">
          Kind
          <select value={draft.category} onChange={(e) => onChange(draft.id, { category: e.target.value as LogCategory, minutes: e.target.value === "nap" ? draft.minutes : "" })} disabled={disabled} className={`${field} mt-1 block w-full`}>
            {LOG_CATEGORIES.map((category) => <option key={category} value={category}>{CATEGORY_LABEL[category]}</option>)}
          </select>
        </label>
        <label className="block text-base font-bold">
          How it went
          <select value={draft.tone} onChange={(e) => onChange(draft.id, { tone: e.target.value as LogTone })} disabled={disabled} className={`${field} mt-1 block w-full`}>
            {LOG_TONES.map((tone) => <option key={tone} value={tone}>{TONE_LABEL[tone]}</option>)}
          </select>
        </label>
        {draft.category === "nap" && (
          <label className="block text-base font-bold">
            Minutes asleep (optional)
            <input inputMode="numeric" value={draft.minutes} onChange={(e) => onChange(draft.id, { minutes: e.target.value })} disabled={disabled} className={`${field} mt-1 block w-full`} />
          </label>
        )}
      </div>
      {ambiguous && <p className="text-base text-ink/80">More than one person matches: {draft.candidates.map((c) => c.name.replace(/\.$/, "")).join(", ")}. Choose who you meant.</p>}
      <label className="block text-base font-bold">
        What happened
        <textarea value={draft.detail} onChange={(e) => onChange(draft.id, { detail: e.target.value })} disabled={disabled} rows={2} maxLength={DETAIL_MAX + 50} className={`${field} mt-1 block w-full`} />
      </label>
      {problem && <p role="alert" className="text-base font-semibold text-red-700">{problem}</p>}
      {draft.error && <p role="alert" className="text-base font-semibold text-red-700">{draft.error}</p>}
      <button type="button" onClick={() => onRemove(draft.id)} disabled={disabled} className="text-base font-semibold underline">Remove this entry</button>
    </li>
  );
}
