import { useCallback, useEffect, useRef, useState } from "react";
import { onAuthStateChanged, signInAnonymously } from "firebase/auth";
import { collection, doc, onSnapshot } from "firebase/firestore";
import { authErrorMessage } from "../lib/authErrors.ts";
import { kioskFirebase } from "../lib/firebaseKiosk.ts";
import { formatCode, requestPairingCode } from "../lib/pairing.ts";
import { parseRosterPerson, type RosterPerson } from "../lib/roster.ts";

/*
  The shared-tablet screen (/kiosk). It uses its own anonymous identity (see firebaseKiosk.ts).

  States:
    starting  - signing in and checking whether this tablet is already paired
    unpaired  - shows a pairing code for an owner to approve in the app (a new code is made when it runs out)
    paired    - shows who is on the roster (check-in arrives in the next step)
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
  return <Shell><RosterScreen paired={paired} /></Shell>;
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

function RosterScreen({ paired }: { paired: Paired }) {
  const [people, setPeople] = useState<RosterPerson[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!kioskFirebase) return;
    return onSnapshot(
      collection(kioskFirebase.db, "organizations", paired.orgId, "roster"),
      (snapshot) => {
        const next: RosterPerson[] = [];
        let unreadable = 0;
        for (const document of snapshot.docs) {
          const person = parseRosterPerson(document.id, document.data());
          if (person) next.push(person);
          else unreadable += 1;
        }
        next.sort((a, b) => a.firstName.localeCompare(b.firstName, undefined, { sensitivity: "base" }) || a.lastInitial.localeCompare(b.lastInitial));
        setPeople(next.filter((person) => !person.archived));
        setSkipped(unreadable);
        setState("ready");
      },
      (e) => {
        setError(authErrorMessage(e));
        setState("error");
      },
    );
  }, [paired.orgId]);

  return (
    <div className="space-y-6">
      <header>
        <p className="font-bold text-ink-soft">{paired.name}</p>
        <h1 className="text-3xl font-extrabold tracking-tight">Who is here?</h1>
      </header>
      {state === "loading" ? <p className="text-xl" role="status">Loading…</p> : null}
      {state === "error" ? <p role="alert" className="text-xl">{error}</p> : null}
      {state === "ready" && people.length === 0 ? <p className="text-xl">Nobody is on the list yet. Add people in CareForAll first.</p> : null}
      {skipped > 0 ? <p role="status" className="text-ink-soft">{skipped} {skipped === 1 ? "entry" : "entries"} couldn't be read.</p> : null}
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {people.map((person) => (
          <li key={person.id} className="rounded-2xl border-2 border-line bg-white p-5 text-2xl font-extrabold">
            {person.firstName} {person.lastInitial}
          </li>
        ))}
      </ul>
    </div>
  );
}
