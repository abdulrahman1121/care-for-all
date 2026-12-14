import { appError } from "./timeout.ts";
import { authErrorMessage } from "./authErrors.ts";

/*
  The Patterns screen's data: what the backend's GET /api/insights answers, checked before it is shown.
  The words of each observation are written by the backend from fixed templates (numbers only, never an illness
  name, always "an observation, not a conclusion"). This file never builds medical-sounding text of its own.
*/
export const DISCLAIMER_FALLBACK = "These are observations from your own logs, not diagnoses or conclusions.";

export const KIND_LABEL = {
  concern_increase: "More concerning notes",
  nap_shorter: "Shorter naps",
  attendance_drop: "Fewer days here",
} as const;
export type ObservationKind = keyof typeof KIND_LABEL;

export interface PatternObservation {
  personId: string;
  personName: string;
  kind: ObservationKind;
  title: string;
  detail: string;
  windowStart: Date | null;
  windowEnd: Date | null;
}

export interface PatternsResult {
  disclaimer: string;
  observations: PatternObservation[];
  peopleConsidered: number;
  peopleWithEnoughHistory: number;
  /** The backend hit a read limit, so very large organizations may be partly covered. */
  truncated: boolean;
  /** Documents the backend could not read, plus observations this screen could not read. */
  skipped: number;
}

function isKind(value: unknown): value is ObservationKind {
  return typeof value === "string" && Object.hasOwn(KIND_LABEL, value);
}
function asDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
function count(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

/* Never trust the shape of an answer: anything unexpected is dropped and counted, never shown half-filled. */
export function parseInsights(json: unknown): PatternsResult {
  if (typeof json !== "object" || json === null) throw appError("api/error");
  const body = json as Record<string, unknown>;
  if (!Array.isArray(body.observations)) throw appError("api/error");
  const coverage = typeof body.coverage === "object" && body.coverage !== null ? (body.coverage as Record<string, unknown>) : {};
  const observations: PatternObservation[] = [];
  let skipped = count(body.skippedDocuments);
  for (const raw of body.observations) {
    const item = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : null;
    if (!item || typeof item.personId !== "string" || typeof item.personName !== "string" || !isKind(item.kind) || typeof item.title !== "string" || typeof item.detail !== "string" || item.title === "" || item.detail === "") {
      skipped += 1;
      continue;
    }
    observations.push({ personId: item.personId, personName: item.personName, kind: item.kind, title: item.title, detail: item.detail, windowStart: asDate(item.windowStart), windowEnd: asDate(item.windowEnd) });
  }
  return {
    disclaimer: typeof body.disclaimer === "string" && body.disclaimer.trim() !== "" ? body.disclaimer : DISCLAIMER_FALLBACK,
    observations,
    peopleConsidered: count(coverage.peopleConsidered),
    peopleWithEnoughHistory: count(coverage.peopleWithEnoughHistory),
    truncated: body.truncated === true,
    skipped,
  };
}

/** Observations grouped by person, in the order the backend sent them (people with the most observations come first). */
export function groupByPerson(observations: readonly PatternObservation[]): { personId: string; personName: string; items: PatternObservation[] }[] {
  const groups = new Map<string, { personId: string; personName: string; items: PatternObservation[] }>();
  for (const observation of observations) {
    const group = groups.get(observation.personId) ?? { personId: observation.personId, personName: observation.personName, items: [] };
    group.items.push(observation);
    groups.set(observation.personId, group);
  }
  return [...groups.values()];
}

/** The browser's own time zone, so "today" and "this week" mean the same as on the staff member's clock. */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** Same errors as the note assistant, but in words about this screen. */
export function patternsErrorMessage(error: unknown): string {
  const code = typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : "";
  switch (code) {
    case "api/not-configured":
      return "Patterns aren't set up on this site yet.";
    case "api/unreachable":
      return "We couldn't reach the server that works out patterns. Check your connection and try again.";
    case "api/timeout":
      return "Working out patterns took too long. Try again in a moment.";
    case "api/bad-request":
      return "Your browser's time zone wasn't accepted. Please contact us if this keeps happening.";
    case "api/unavailable":
      return "Patterns can't be worked out right now because the data couldn't be read. Try again in a moment.";
    case "api/error":
      return "The server sent something we couldn't understand. Try again, and contact us if it keeps happening.";
    default:
      return authErrorMessage(error);
  }
}
