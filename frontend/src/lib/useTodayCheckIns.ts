import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, query, Timestamp, where, type Firestore } from "firebase/firestore";
import { authErrorMessage } from "./authErrors.ts";
import { parseCheckIn, presenceFrom, startOfLocalDay, type CheckInEvent, type Presence } from "./checkin.ts";

export interface TodayState {
  events: CheckInEvent[];
  presence: Map<string, Presence>;
  /** Events made on this device that the server has not confirmed yet. */
  pendingCount: number;
  skipped: number;
  status: "loading" | "ready" | "error";
  error: string;
}

/*
  Today's check-in events (since midnight in this device's time zone), followed live, and who is in right now.
  The day is decided by the tap's own clock reading (clientAt), NOT the server time: an event that was made on this
  device and not sent yet has no server time, so a query on the server time would hide it from the very tablet that
  made it (seen in a real browser test).
  The screen keeps itself correct across midnight: a timer re-runs the query for the new day.
  `includeMetadataChanges` makes the list update again when an event made offline is confirmed by the server,
  so the "waiting to sync" label disappears by itself.
*/
export function useTodayCheckIns(db: Firestore | undefined, orgId: string | undefined): TodayState {
  const [day, setDay] = useState(() => startOfLocalDay(new Date()).getTime());
  const [state, setState] = useState<Omit<TodayState, "presence" | "pendingCount">>({ events: [], skipped: 0, status: "loading", error: "" });

  // Wake up just after the next local midnight and move to the new day.
  useEffect(() => {
    const nextMidnight = startOfLocalDay(new Date(day + 36 * 3600_000)).getTime(); // 36 h later is always inside the next day, even across a clock change
    const timer = setTimeout(() => setDay(startOfLocalDay(new Date()).getTime()), Math.max(1000, nextMidnight - Date.now() + 1000));
    return () => clearTimeout(timer);
  }, [day]);

  useEffect(() => {
    if (!db || !orgId) return;
    setState((current) => ({ ...current, status: "loading" }));
    return onSnapshot(
      query(collection(db, "organizations", orgId, "checkins"), where("clientAt", ">=", Timestamp.fromMillis(day))),
      { includeMetadataChanges: true },
      (snapshot) => {
        const events: CheckInEvent[] = [];
        let skipped = 0;
        for (const document of snapshot.docs) {
          // "estimate": a write that only exists on this device has no server time yet, so use a local estimate for ordering.
          const event = parseCheckIn(document.id, document.data({ serverTimestamps: "estimate" }), document.metadata.hasPendingWrites);
          if (event) events.push(event);
          else skipped += 1;
        }
        setState({ events, skipped, status: "ready", error: "" });
      },
      (error) => setState({ events: [], skipped: 0, status: "error", error: authErrorMessage(error) }),
    );
  }, [db, orgId, day]);

  const presence = useMemo(() => presenceFrom(state.events), [state.events]);
  const pendingCount = useMemo(() => state.events.filter((event) => event.pending).length, [state.events]);
  return { ...state, presence, pendingCount };
}
