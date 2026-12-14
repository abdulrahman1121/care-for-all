import { collection, doc, getDoc, Timestamp, serverTimestamp, writeBatch, type Firestore } from "firebase/firestore";
import { appError, withTimeout } from "./timeout.ts";

/*
  Daily log entries: one thing that happened with one person (a meal, a nap, a mood...).
  Entries are written by staff AFTER they have reviewed them. They are never edited; a mistake is fixed by adding another
  entry, and the owner can delete one. The category and tone words are also in firestore.rules and in the Java backend
  (FirestoreOrgDataReader): keep the three in sync.
*/
export const LOG_CATEGORIES = ["meal", "nap", "mood", "activity", "health", "incident", "note"] as const;
export type LogCategory = (typeof LOG_CATEGORIES)[number];
export const LOG_TONES = ["positive", "neutral", "concern"] as const;
export type LogTone = (typeof LOG_TONES)[number];
export type LogSource = "typed" | "voice" | "manual";

export const DETAIL_MAX = 300; // keep in sync with firestore.rules
export const NAP_MINUTES_MAX = 600;
export const NOTE_MAX = 2000; // what the backend accepts for one note
/** One batched write may touch only 19 different people (a rules-engine limit, measured); stay below it. */
export const MAX_PEOPLE_PER_BATCH = 15;
const SAVE_TIMEOUT_MS = 15_000;

export const CATEGORY_LABEL: Record<LogCategory, string> = {
  meal: "Meal", nap: "Nap", mood: "Mood", activity: "Activity", health: "Health", incident: "Incident", note: "Note",
};
export const TONE_LABEL: Record<LogTone, string> = { positive: "Positive", neutral: "Neutral", concern: "Worth watching" };

export function isCategory(value: unknown): value is LogCategory {
  return typeof value === "string" && (LOG_CATEGORIES as readonly string[]).includes(value);
}
export function isTone(value: unknown): value is LogTone {
  return typeof value === "string" && (LOG_TONES as readonly string[]).includes(value);
}

/** An entry being edited before it is saved. `minutes` is the text of the box so a half-typed number is not lost. */
export interface Draft {
  /** Also the id the entry will have in the database: made once, reused by every retry, so a retry can never save it twice. */
  id: string;
  personId: string | null;
  /** Other people the note could have meant (two children with the same first name). */
  candidates: { personId: string; name: string }[];
  category: LogCategory;
  tone: LogTone;
  minutes: string;
  detail: string;
  source: LogSource;
  /** A save of this draft timed out: it may or may not have reached the server, so check before saving it again. */
  maybeSaved?: boolean;
  error?: string;
}

export function newLogId(db: Firestore, orgId: string): string {
  return doc(collection(db, "organizations", orgId, "logs")).id;
}

/** Why a draft cannot be saved yet, or "" if it can. */
export function draftProblem(draft: Draft, activePeople: ReadonlySet<string>): string {
  if (!draft.personId || !activePeople.has(draft.personId)) return "Choose who this is about.";
  const detail = draft.detail.trim();
  if (detail.length < 1) return "Write what happened.";
  if (detail.length > DETAIL_MAX) return `Please keep it under ${DETAIL_MAX} characters.`;
  if (draft.category === "nap" && draft.minutes.trim() !== "") {
    if (!/^\d{1,3}$/.test(draft.minutes.trim()) || Number(draft.minutes) > NAP_MINUTES_MAX) return `Nap minutes must be a whole number from 0 to ${NAP_MINUTES_MAX}.`;
  }
  return "";
}

/*
  Splits drafts into groups for separate batched writes, so no group touches more than `maxPeople` different people
  (the rules look each person up once per batch, and one batch is limited to 20 lookups). Order is kept.
*/
export function chunkByPeople<T>(items: readonly T[], personOf: (item: T) => string, maxPeople = MAX_PEOPLE_PER_BATCH): T[][] {
  const chunks: T[][] = [];
  let current: T[] = [];
  let people = new Set<string>();
  for (const item of items) {
    const person = personOf(item);
    if (!people.has(person) && people.size >= maxPeople) {
      chunks.push(current);
      current = [];
      people = new Set();
    }
    people.add(person);
    current.push(item);
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function errorCode(error: unknown): string {
  return typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : "";
}

export type SaveOutcome = { id: string; ok: true } | { id: string; ok: false; code: string };

/*
  Saves reviewed drafts. Each group is ONE batch (all of its entries or none). Failure design:
  - a group that fails does not stop the others; every draft gets its own outcome, so the screen can keep exactly the
    unsaved ones for a retry;
  - a draft whose earlier attempt timed out is first looked up by its id: if it is already there it counts as saved
    (a retry would otherwise be refused as an "update" and look like a permission problem);
  - nothing is ever saved twice, because the id was made before the first attempt.
*/
export async function saveDrafts(db: Firestore, orgId: string, authorUid: string, drafts: readonly Draft[], timeoutMs = SAVE_TIMEOUT_MS): Promise<SaveOutcome[]> {
  const outcomes: SaveOutcome[] = [];
  for (const chunk of chunkByPeople(drafts, (draft) => draft.personId ?? "")) {
    const todo: Draft[] = [];
    for (const draft of chunk) {
      if (draft.maybeSaved) {
        try {
          if ((await withTimeout(getDoc(doc(db, "organizations", orgId, "logs", draft.id)), timeoutMs)).exists()) {
            outcomes.push({ id: draft.id, ok: true });
            continue;
          }
        } catch {
          /* could not check: go on and try to save it; the rules refuse a second copy anyway */
        }
      }
      todo.push(draft);
    }
    if (todo.length === 0) continue;

    const batch = writeBatch(db);
    for (const draft of todo) {
      const data: Record<string, unknown> = {
        personId: draft.personId,
        category: draft.category,
        tone: draft.tone,
        detail: draft.detail.trim(),
        source: draft.source,
        loggedAt: Timestamp.now(),
        createdAt: serverTimestamp(),
        authorUid,
      };
      if (draft.category === "nap" && draft.minutes.trim() !== "") data.minutes = Number(draft.minutes);
      batch.set(doc(db, "organizations", orgId, "logs", draft.id), data);
    }
    try {
      await withTimeout(batch.commit(), timeoutMs);
      for (const draft of todo) outcomes.push({ id: draft.id, ok: true });
    } catch (error: unknown) {
      const code = errorCode(error);
      for (const draft of todo) outcomes.push({ id: draft.id, ok: false, code });
    }
  }
  return outcomes;
}

/** An entry as stored. */
export interface LogEntry {
  id: string;
  personId: string;
  category: LogCategory;
  tone: LogTone;
  minutes: number | null;
  detail: string;
  source: LogSource;
  loggedAt: Date;
  pending: boolean;
}

function toDate(value: unknown): Date | null {
  return typeof value === "object" && value !== null && "toDate" in value && typeof value.toDate === "function" ? (value.toDate() as Date) : null;
}

/** A stored document -> an entry, or null if it is damaged (the caller counts and skips those). */
export function parseLog(id: string, data: Record<string, unknown>, pending: boolean): LogEntry | null {
  const { personId, category, tone, minutes, detail, source } = data;
  const loggedAt = toDate(data.loggedAt);
  if (typeof personId !== "string" || personId === "" || !isCategory(category) || !isTone(tone) || typeof detail !== "string" || !loggedAt) return null;
  if (source !== "typed" && source !== "voice" && source !== "manual") return null;
  if (minutes !== undefined && (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 0 || minutes > NAP_MINUTES_MAX)) return null;
  return { id, personId, category, tone, minutes: typeof minutes === "number" ? minutes : null, detail, source, loggedAt, pending };
}

/*
  What the backend's POST /api/logs/parse answers, turned into drafts. We never trust the shape of an answer: anything
  that is not exactly what we expect is dropped (and counted), never shown half-filled.
*/
export interface ParsedNote {
  drafts: Omit<Draft, "id">[];
  warnings: string[];
  dropped: number;
}

export function parseInterpretation(json: unknown, source: LogSource): ParsedNote {
  const result: ParsedNote = { drafts: [], warnings: [], dropped: 0 };
  if (typeof json !== "object" || json === null) throw appError("api/error");
  const { entries, warnings } = json as { entries?: unknown; warnings?: unknown };
  if (!Array.isArray(entries)) throw appError("api/error");
  if (Array.isArray(warnings)) result.warnings = warnings.filter((w): w is string => typeof w === "string").slice(0, 10);
  for (const raw of entries) {
    if (typeof raw !== "object" || raw === null) { result.dropped++; continue; }
    const entry = raw as Record<string, unknown>;
    if (!isCategory(entry.category) || !isTone(entry.tone) || typeof entry.detail !== "string") { result.dropped++; continue; }
    const candidates = Array.isArray(entry.candidates)
      ? entry.candidates.flatMap((c: unknown) => {
          const person = c as { personId?: unknown; name?: unknown };
          return typeof person?.personId === "string" && typeof person.name === "string" ? [{ personId: person.personId, name: person.name }] : [];
        })
      : [];
    const minutes = typeof entry.minutes === "number" && Number.isInteger(entry.minutes) && entry.category === "nap" ? String(entry.minutes) : "";
    result.drafts.push({
      personId: typeof entry.personId === "string" ? entry.personId : null,
      candidates,
      category: entry.category,
      tone: entry.tone,
      minutes,
      detail: entry.detail.slice(0, DETAIL_MAX),
      source,
    });
  }
  return result;
}
