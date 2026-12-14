import { useRef, useState } from "react";
import { useAuth } from "../auth/AuthContext.tsx";
import { authErrorMessage } from "../lib/authErrors.ts";
import { formatTime, newEventId, recordCheckIn, type CheckInKind } from "../lib/checkin.ts";
import { firebase } from "../lib/firebase.ts";
import type { RosterPerson } from "../lib/roster.ts";
import { useRoster } from "../lib/useRoster.ts";
import { useTodayCheckIns } from "../lib/useTodayCheckIns.ts";

/*
  Today's attendance for the owner: who is in right now, since when, and buttons to record a check-in or out by
  hand (for example when no tablet is paired, or to fix a mistake: events are never edited, a new one is added).
  Failure design: the event id is made on the first click and kept until the write succeeds, so pressing the button
  again after "we couldn't confirm" can never record twice; if the earlier write did go through the second attempt
  is refused by the rules and we say it was already recorded.
*/
export default function TodayPanel() {
  const { user, organization } = useAuth();
  const orgId = organization?.id;
  const db = firebase?.db;
  const roster = useRoster(db, orgId);
  const today = useTodayCheckIns(db, orgId);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rowMessage, setRowMessage] = useState<Record<string, string>>({});
  const ids = useRef(new Map<string, string>()); // "personId:kind" -> event id kept across retries
  const retried = useRef(new Set<string>()); // keys whose first attempt failed without a clear answer (timeout)

  if (!db || !orgId || !user) return <p className="text-lg">This isn't available right now. Please try again later.</p>;

  async function record(person: RosterPerson, kind: CheckInKind) {
    const key = `${person.id}:${kind}`;
    const eventId = ids.current.get(key) ?? newEventId(db!, orgId!);
    ids.current.set(key, eventId);
    setBusyId(person.id);
    setRowMessage((current) => ({ ...current, [person.id]: "" }));
    try {
      await recordCheckIn(db!, orgId!, { id: eventId, personId: person.id, kind, writerUid: user!.uid }, 15_000);
      ids.current.delete(key);
      retried.current.delete(key);
    } catch (error: unknown) {
      const code = typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : "";
      if (code === "permission-denied" && ids.current.has(key) && retried.current.has(key)) {
        // The first attempt reached the server after all: this id is already stored.
        ids.current.delete(key);
        retried.current.delete(key);
        setRowMessage((current) => ({ ...current, [person.id]: "That was already recorded." }));
      } else {
        retried.current.add(key);
        setRowMessage((current) => ({ ...current, [person.id]: authErrorMessage(error) }));
      }
    } finally {
      setBusyId(null);
    }
  }
  const here = roster.people.filter((person) => today.presence.get(person.id)?.state === "in").length;

  return (
    <section aria-labelledby="today-heading" className="space-y-4">
      <div>
        <h2 id="today-heading" className="text-2xl font-extrabold tracking-tight">Today</h2>
        {roster.status === "ready" ? <p className="mt-1 text-lg text-ink-soft">{here} of {roster.people.length} here now</p> : null}
      </div>
      {roster.status === "loading" || today.status === "loading" ? <p role="status" className="text-ink-soft">Loading…</p> : null}
      {roster.status === "error" || today.status === "error" ? <p role="alert" className="text-lg">{roster.error || today.error}</p> : null}
      {today.pendingCount > 0 ? <p role="status" className="text-ink-soft">{today.pendingCount} saving…</p> : null}
      {today.skipped + roster.skipped > 0 ? (
        <p role="status" className="text-ink-soft">
          {today.skipped + roster.skipped} {today.skipped + roster.skipped === 1 ? "record" : "records"} couldn't be read.
        </p>
      ) : null}
      {roster.status === "ready" && roster.people.length === 0 ? (
        <p className="text-ink-soft">Nobody is on the roster yet. People appear here after you add them (or edit an older entry once) under People.</p>
      ) : null}
      <ul className="space-y-3">
        {roster.people.map((person) => {
          const presence = today.presence.get(person.id);
          const isIn = presence?.state === "in";
          return (
            <li key={person.id} className="rounded-2xl border-2 border-line bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-lg font-extrabold">{person.firstName} {person.lastInitial}.</p>
                  <p className="text-ink-soft">
                    {presence ? `${isIn ? "Here since" : "Left at"} ${formatTime(presence.since)}` : "Not here yet today"}
                    {presence?.pending ? " · saving…" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyId === person.id}
                  onClick={() => void record(person, isIn ? "out" : "in")}
                  className="rounded-full border-2 border-ink px-4 py-2 font-bold disabled:opacity-60"
                >
                  {isIn ? "Check out" : "Check in"}
                </button>
              </div>
              {rowMessage[person.id] ? <p role="alert" className="mt-2 font-medium text-red-900">{rowMessage[person.id]}</p> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
