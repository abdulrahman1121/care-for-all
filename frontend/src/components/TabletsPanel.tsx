import { useEffect, useState, type FormEvent } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { useAuth } from "../auth/AuthContext.tsx";
import { authErrorMessage } from "../lib/authErrors.ts";
import { firebase } from "../lib/firebase.ts";
import { approveTablet, parseTablet, revokeTablet, TABLET_NAME_MAX, type Tablet } from "../lib/pairing.ts";

/*
  Shared tablets for this organization: pair a new one with the code it shows, see the paired ones, remove one.
  Failure design: each form keeps what was typed when something fails and says why; double clicks are ignored while
  saving; removing a tablet asks for a second click (it stops working immediately); damaged records are skipped and counted.
*/
export default function TabletsPanel() {
  const { user, organization } = useAuth();
  const orgId = organization?.id;
  const [tablets, setTablets] = useState<Tablet[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [paired, setPaired] = useState("");

  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [rowError, setRowError] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!firebase || !orgId) return;
    setState("loading");
    return onSnapshot(
      query(collection(firebase.db, "kiosks"), where("orgId", "==", orgId)),
      (snapshot) => {
        const next: Tablet[] = [];
        let unreadable = 0;
        for (const document of snapshot.docs) {
          const tablet = parseTablet(document.id, document.data(), document.metadata.hasPendingWrites);
          if (tablet) next.push(tablet);
          else unreadable += 1;
        }
        setTablets(next.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })));
        setSkipped(unreadable);
        setState("ready");
      },
      (error) => {
        setLoadError(authErrorMessage(error));
        setState("error");
      },
    );
  }, [orgId, attempt]);

  if (!firebase || !orgId || !user) return <p className="text-lg">This isn't available right now. Please try again later.</p>;
  const db = firebase.db;

  async function pair(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setFormError("");
    setPaired("");
    try {
      await approveTablet(db, user!.uid, orgId!, code, name);
      setPaired(`"${name.trim()}" is paired. It should switch to its roster within a few seconds.`);
      setCode("");
      setName("");
    } catch (error: unknown) {
      setFormError(authErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function remove(tablet: Tablet) {
    if (confirmId !== tablet.id) {
      setConfirmId(tablet.id);
      return;
    }
    setRemoving(tablet.id);
    setRowError((current) => ({ ...current, [tablet.id]: "" }));
    try {
      await revokeTablet(db, tablet.id);
      setConfirmId(null);
    } catch (error: unknown) {
      setRowError((current) => ({ ...current, [tablet.id]: authErrorMessage(error) }));
    } finally {
      setRemoving(null);
    }
  }

  return (
    <section aria-labelledby="tablets-heading" className="space-y-6">
      <div>
        <h2 id="tablets-heading" className="text-2xl font-extrabold tracking-tight">Shared tablets</h2>
        <p className="mt-1 max-w-2xl text-ink-soft">
          A shared tablet shows only first names and the first letter of each last name. Open <span className="font-mono">/kiosk</span> on the
          tablet, then type the code it shows below.
        </p>
      </div>

      <form onSubmit={(event) => void pair(event)} className="max-w-md space-y-4 rounded-2xl border-2 border-line bg-white p-5" noValidate>
        <h3 className="text-xl font-extrabold">Pair a tablet</h3>
        <label className="block">
          <span className="font-bold">Code shown on the tablet</span>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={12}
            className="mt-1 block w-full rounded-xl border-2 border-line px-4 py-3 font-mono text-xl uppercase tracking-widest"
          />
        </label>
        <label className="block">
          <span className="font-bold">Name for this tablet</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={TABLET_NAME_MAX}
            placeholder="Front desk"
            className="mt-1 block w-full rounded-xl border-2 border-line px-4 py-3 text-lg"
          />
        </label>
        {formError ? <p role="alert" className="font-medium text-red-900">{formError}</p> : null}
        {paired ? <p role="status" className="font-medium text-accent-deep">{paired}</p> : null}
        <button type="submit" disabled={saving} className="rounded-full bg-ink px-5 py-2.5 font-bold text-paper disabled:opacity-60">
          {saving ? "Pairing…" : "Pair this tablet"}
        </button>
      </form>

      <div>
        <h3 className="text-xl font-extrabold">Paired tablets</h3>
        {state === "loading" ? <p className="mt-3 text-ink-soft" role="status">Loading…</p> : null}
        {state === "error" ? (
          <div role="alert" className="mt-3 space-y-3">
            <p className="text-lg">{loadError}</p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="rounded-full border-2 border-ink px-5 py-2.5 font-bold">Try again</button>
          </div>
        ) : null}
        {state === "ready" && skipped > 0 ? <p role="status" className="mt-3 text-ink-soft">{skipped} {skipped === 1 ? "record" : "records"} couldn't be read.</p> : null}
        {state === "ready" && tablets.length === 0 ? <p className="mt-3 text-ink-soft">No tablets are paired yet.</p> : null}
        <ul className="mt-3 space-y-3">
          {tablets.map((tablet) => (
            <li key={tablet.id} className="rounded-2xl border-2 border-line bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-lg font-extrabold">
                    {tablet.name}
                    {tablet.pending ? <span className="ml-3 rounded-full bg-line px-3 py-1 text-base font-bold">Saving…</span> : null}
                  </p>
                  {tablet.pairedAt ? <p className="text-ink-soft">Paired {tablet.pairedAt.toLocaleDateString(undefined, { dateStyle: "medium" })}</p> : null}
                </div>
                <button
                  type="button"
                  onClick={() => void remove(tablet)}
                  disabled={removing === tablet.id}
                  className="rounded-full border-2 border-ink px-4 py-2 font-bold disabled:opacity-60"
                >
                  {confirmId === tablet.id ? "Yes, remove it now" : "Remove"}
                </button>
              </div>
              {confirmId === tablet.id ? <p className="mt-2 text-ink-soft">The tablet stops working immediately. Click again to confirm.</p> : null}
              {rowError[tablet.id] ? <p role="alert" className="mt-2 font-medium text-red-900">{rowError[tablet.id]}</p> : null}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
