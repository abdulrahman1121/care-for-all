import { useCallback, useEffect, useRef, useState } from "react";
import { onAuthStateChanged, signInAnonymously } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { authErrorMessage } from "../lib/authErrors.ts";
import { kioskFirebase } from "../lib/firebaseKiosk.ts";
import { formatCode, requestPairingCode } from "../lib/pairing.ts";
import { formatTime, newEventId, recordCheckIn, type CheckInKind } from "../lib/checkin.ts";
import type { RosterPerson } from "../lib/roster.ts";
import { useRoster } from "../lib/useRoster.ts";
import { useTodayCheckIns } from "../lib/useTodayCheckIns.ts";

/*
  The shared-tablet screen (/kiosk). It uses its own anonymous identity (see firebaseKiosk.ts).

  States:
    starting  - signing in and checking whether this tablet is already paired
    unpaired  - shows a pairing code for an owner to approve in the app (a new code is made when it runs out)
    paired    - shows who is on the roster; tapping a name asks "Check in" / "Check out", works offline
  If the owner revokes the tablet, its document disappears and the screen goes back to "unpaired" with a notice.
*/
type Paired = { orgId: string; name: string };

const CODE_LIFETIME_MS = 14 * 60 * 1000; // a little under the 15 minutes the rules allow

export default function Kiosk() {
  const [uid, setUid] = useState<string | null>(null);
  const [startError, setStartError] = useState("");
  const [paired, setPaired] = useState<Paired | null | "unknown">("unknown");
  const [wasRevoked, setWasRevoked] = useState(false);
  const hadPairing = useRef(false);

  // 1. Anonymous sign-in. The session survives reloads, so a paired tablet stays paired.
  useEffect(() => {
    if (!kioskFirebase) return;
    const { auth } = kioskFirebase;
    let asked = false;
    return onAuthStateChanged(auth, (user) => {
      if (user) {
        setUid(user.uid);
      } else if (!asked) {
        asked = true;
        signInAnonymously(auth).catch((error: unknown) => setStartError(authErrorMessage(error)));
      }
    });
  }, []);

  // 2. Is this tablet paired? Watch its own kiosk document.
  useEffect(() => {
    if (!kioskFirebase || !uid) return;
    return onSnapshot(
      doc(kioskFirebase.db, "kiosks", uid),
      (snapshot) => {
        const data = snapshot.data();
        if (snapshot.exists() && typeof data?.orgId === "string" && typeof data.name === "string") {
          hadPairing.current = true;
          setWasRevoked(false);
          setPaired({ orgId: data.orgId, name: data.name });
        } else {
          if (hadPairing.current) setWasRevoked(true);
          hadPairing.current = false;
          setPaired(null);
        }
      },
      (error) => setStartError(authErrorMessage(error)),
    );
  }, [uid]);

  if (!kioskFirebase) return <Shell><p className="text-xl">This isn't available right now.</p></Shell>;
  if (startError) return <Shell><p role="alert" className="text-xl">{startError}</p></Shell>;
  if (!uid || paired === "unknown") return <Shell><p className="text-xl" role="status">Starting…</p></Shell>;
  if (paired === null) return <Shell><PairingScreen uid={uid} revoked={wasRevoked} /></Shell>;
  return <Shell><RosterScreen paired={paired} uid={uid} /></Shell>;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-paper px-6 py-10 text-ink">
      <div className="mx-auto max-w-4xl">{children}</div>
    </main>
  );
}

function PairingScreen({ uid, revoked }: { uid: string; revoked: boolean }) {
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0); // bump to ask for a fresh code

  const fresh = useCallback(() => setRound((n) => n + 1), []);

  useEffect(() => {
    if (!kioskFirebase) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setCode(null);
    setError("");
    requestPairingCode(kioskFirebase.db, uid)
      .then((made) => {
        if (cancelled) return;
        setCode(made);
        // The code stops working after 15 minutes, so replace it before that happens.
        timer = setTimeout(fresh, CODE_LIFETIME_MS);
      })
      .catch((e: unknown) => !cancelled && setError(authErrorMessage(e)));
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [uid, round, fresh]);

  return (
    <div className="space-y-6 text-center">
      <h1 className="text-3xl font-extrabold tracking-tight">Set up this tablet</h1>
      {revoked ? (
        <p role="status" className="rounded-xl border-2 border-line px-4 py-3 text-lg">
          This tablet was removed from its organization. To use it again, pair it with a new code.
        </p>
      ) : null}
      <p className="text-xl">In CareForAll on your own device, open Check-in, choose "Pair a tablet", and type this code:</p>
      {code ? (
        <p aria-live="polite" className="font-mono text-6xl font-extrabold tracking-[0.2em]">
          {formatCode(code)}
        </p>
      ) : error ? null : (
        <p className="text-xl" role="status">Making a code…</p>
      )}
      {error ? (
        <div role="alert" className="space-y-3">
          <p className="text-lg">{error}</p>
          <button type="button" onClick={fresh} className="rounded-full border-2 border-ink px-5 py-2.5 font-bold">
            Try again
          </button>
        </div>
      ) : (
        <p className="text-ink-soft">This page waits and continues by itself once the code is approved. The code lasts 15 minutes, then a new one appears.</p>
      )}
    </div>
  );
}

function RosterScreen({ paired, uid }: { paired: Paired; uid: string }) {
  const db = kioskFirebase!.db;
  const roster = useRoster(db, paired.orgId);
  const today = useTodayCheckIns(db, paired.orgId);
  const [selected, setSelected] = useState<RosterPerson | null>(null);
  const [notice, setNotice] = useState("");
  const [failures, setFailures] = useState<string[]>([]);
  const online = useOnline();

  // A short confirmation after a tap, then it clears itself.
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  function confirm(person: RosterPerson, kind: CheckInKind) {
    setSelected(null);
    // No await on purpose: offline, the server never answers, and the person must not be left waiting. The event is
    // saved on this tablet at once (it shows in the list as "waiting to sync") and sent when the connection returns.
    recordCheckIn(db, paired.orgId, { id: newEventId(db, paired.orgId), personId: person.id, kind, writerUid: uid }).catch((error: unknown) => {
      // Arrives later, for example when the owner removed this tablet while it was offline.
      setFailures((current) => [...current, `${person.firstName} ${person.lastInitial}: ${authErrorMessage(error)}`]);
    });
    setNotice(`${person.firstName} ${person.lastInitial} checked ${kind}.`);
  }

  return (
    <div className="space-y-6 pb-40">
      <header>
        <p className="font-bold text-ink-soft">{paired.name}</p>
        <h1 className="text-3xl font-extrabold tracking-tight">Who is here?</h1>
      </header>

      {!online ? (
        <p role="status" className="rounded-xl border-2 border-line bg-white px-4 py-3 text-lg">
          No internet connection. Check-ins are saved on this tablet and sent when the connection returns.
        </p>
      ) : null}
      {today.pendingCount > 0 ? (
        <p role="status" className="rounded-xl border-2 border-line bg-white px-4 py-3 text-lg">
          {today.pendingCount} {today.pendingCount === 1 ? "check-in is" : "check-ins are"} saved on this tablet, waiting to be sent.
        </p>
      ) : null}
      {failures.length > 0 ? (
        <div role="alert" className="space-y-2 rounded-xl border-2 border-red-900 px-4 py-3">
          <p className="font-bold">These check-ins could not be saved. Please tell the owner.</p>
          <ul className="list-disc pl-6">{failures.map((message, index) => <li key={index}>{message}</li>)}</ul>
          <button type="button" onClick={() => setFailures([])} className="rounded-full border-2 border-ink px-4 py-2 font-bold">Dismiss</button>
        </div>
      ) : null}
      {today.status === "error" ? <p role="alert" className="text-lg">{today.error}</p> : null}
      {today.skipped > 0 ? <p role="status" className="text-ink-soft">{today.skipped} check-in {today.skipped === 1 ? "record" : "records"} couldn't be read.</p> : null}

      {roster.status === "loading" ? <p className="text-xl" role="status">Loading…</p> : null}
      {roster.status === "error" ? <p role="alert" className="text-xl">{roster.error}</p> : null}
      {roster.status === "ready" && roster.people.length === 0 ? <p className="text-xl">Nobody is on the list yet. Add people in CareForAll first.</p> : null}
      {roster.skipped > 0 ? <p role="status" className="text-ink-soft">{roster.skipped} {roster.skipped === 1 ? "entry" : "entries"} couldn't be read.</p> : null}

      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {roster.people.map((person) => {
          const presence = today.presence.get(person.id);
          const here = presence?.state === "in";
          return (
            <li key={person.id}>
              <button
                type="button"
                onClick={() => setSelected(person)}
                aria-pressed={here}
                className={`block w-full rounded-2xl border-2 p-5 text-left ${here ? "border-accent-deep bg-accent-tint" : "border-line bg-white"}`}
              >
                <span className="block text-2xl font-extrabold">{person.firstName} {person.lastInitial}</span>
                <span className="mt-1 block text-lg text-ink-soft">
                  {presence ? `${here ? "Here since" : "Left at"} ${formatTime(presence.since)}` : "Not here yet"}
                  {presence?.pending ? " · waiting to be sent" : ""}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <div aria-live="polite" className="min-h-8 text-xl font-bold text-accent-deep">{notice}</div>

      {selected ? (
        <div role="dialog" aria-modal="true" aria-label={`Check ${selected.firstName} in or out`} className="fixed inset-x-0 bottom-0 border-t-4 border-ink bg-paper p-6 shadow-2xl">
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4">
            <p className="text-2xl font-extrabold">{selected.firstName} {selected.lastInitial}</p>
            <div className="flex flex-wrap gap-3">
              {today.presence.get(selected.id)?.state === "in" ? (
                <button type="button" autoFocus onClick={() => confirm(selected, "out")} className="rounded-full bg-ink px-8 py-4 text-xl font-bold text-paper">Check out</button>
              ) : (
                <button type="button" autoFocus onClick={() => confirm(selected, "in")} className="rounded-full bg-ink px-8 py-4 text-xl font-bold text-paper">Check in</button>
              )}
              <button type="button" onClick={() => setSelected(null)} className="rounded-full border-2 border-ink px-8 py-4 text-xl font-bold">Cancel</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** True while the browser believes it has a network connection (it can be wrong, so this is only for a hint). */
function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return online;
}
