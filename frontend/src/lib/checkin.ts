import { collection, doc, setDoc, Timestamp, serverTimestamp, type Firestore } from "firebase/firestore";
import { withTimeout } from "./timeout.ts";

/*
  Check-in events: an append-only log. An event says "this person arrived (in) or left (out)", who recorded it
  (kioskId = the tablet's or the owner's uid), a trusted server time (`at`) and the device's own clock reading
  (`clientAt`, only a label). Nothing is ever edited or deleted (see firestore.rules).
*/
export type CheckInKind = "in" | "out";

export interface CheckInEvent {
  id: string;
  personId: string;
  kind: CheckInKind;
  kioskId: string;
  /** Server time. null while the write is still only on this device. */
  at: Date | null;
  clientAt: Date;
  /** True until the server has confirmed this event (it was made offline, or is still being sent). */
  pending: boolean;
}

function toDate(value: unknown): Date | null {
  return typeof value === "object" && value !== null && "toDate" in value && typeof value.toDate === "function" ? (value.toDate() as Date) : null;
}

/** A stored document -> an event, or null if it is damaged (the caller counts and skips those). */
export function parseCheckIn(id: string, data: Record<string, unknown>, pending: boolean): CheckInEvent | null {
  const { personId, kind, kioskId } = data;
  if (typeof personId !== "string" || personId === "") return null;
  if (kind !== "in" && kind !== "out") return null;
  if (typeof kioskId !== "string") return null;
  const clientAt = toDate(data.clientAt);
  if (!clientAt) return null;
  return { id, personId, kind, kioskId, at: toDate(data.at), clientAt, pending };
}

/** Midnight at the start of the day that contains `now`, in the device's own time zone. */
export function startOfLocalDay(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/*
  The order of events: by the device's own clock reading (`clientAt`, the moment of the tap), then by server time, then by id,
  so every screen computes the same answer.

  Why the device clock and not the server time: a tap made offline gets its server time only when it syncs. If a tablet
  was offline from 8:00 to 9:30, a tap at 8:00 and an owner's check-out made online at 8:30 would otherwise sort wrongly
  (the tablet's tap would be stamped 9:30). The rules keep the device clock honest enough for this: it can be at most
  5 minutes ahead of the server and at most 14 days behind. The server time stays on every event as the audit trail.
*/
export function compareEvents(a: CheckInEvent, b: CheckInEvent): number {
  return (
    a.clientAt.getTime() - b.clientAt.getTime() ||
    (a.at ?? a.clientAt).getTime() - (b.at ?? b.clientAt).getTime() ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

export interface Presence {
  state: "in" | "out";
  /** When the latest event happened: the moment of the tap, as the device recorded it. */
  since: Date;
  /** The latest event is not confirmed by the server yet. */
  pending: boolean;
}

/*
  Who is in right now: the LAST event of each person decides. Duplicate taps ("in" twice) are harmless: the state is
  still "in". Returns a map from person id; a person with no events is simply absent (not here today).
*/
export function presenceFrom(events: readonly CheckInEvent[]): Map<string, Presence> {
  const sorted = [...events].sort(compareEvents);
  const result = new Map<string, Presence>();
  for (const event of sorted) {
    result.set(event.personId, { state: event.kind, since: event.clientAt, pending: event.pending });
  }
  return result;
}

export function newEventId(db: Firestore, orgId: string): string {
  return doc(collection(db, "organizations", orgId, "checkins")).id;
}

/*
  Records one event. The caller makes the event id BEFORE the first attempt (newEventId) and reuses it for any retry,
  so a retry can never record twice: if the first attempt actually reached the server, the retry is refused by the
  rules (a second write to the same id is an update) and the caller can tell the person it was already recorded.

  `timeoutMs` is for the owner's screen (an online action that should say "we couldn't confirm"). The tablet passes
  nothing: a write made offline is kept on the device and sent later, so waiting for the server would never end.
*/
export function recordCheckIn(
  db: Firestore,
  orgId: string,
  event: { id: string; personId: string; kind: CheckInKind; writerUid: string },
  timeoutMs?: number,
): Promise<void> {
  const write = setDoc(doc(db, "organizations", orgId, "checkins", event.id), {
    personId: event.personId,
    kind: event.kind,
    kioskId: event.writerUid,
    at: serverTimestamp(),
    clientAt: Timestamp.now(),
  });
  return timeoutMs ? withTimeout(write, timeoutMs) : write;
}

export function formatTime(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
