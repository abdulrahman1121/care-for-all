import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { useAuth } from "../auth/AuthContext.tsx";
import PersonForm from "../components/PersonForm.tsx";
import type { CareType } from "../data/modules.ts";
import { authErrorMessage } from "../lib/authErrors.ts";
import { formatStoredPhone } from "../lib/contact.ts";
import { firebase } from "../lib/firebase.ts";
import { parsePerson, type Person } from "../lib/person.ts";
import { addPerson, newPersonId, setPersonArchived, updatePerson } from "../lib/savePerson.ts";

// The words on this screen change with the kind of care. The stored data uses neutral names for everyone.
const WORDS: Record<CareType, { plural: string; one: string; contact: string }> = {
  childcare: { plural: "Children", one: "child", contact: "Guardian" },
  "senior-care": { plural: "Residents", one: "resident", contact: "Emergency contact" },
  "disability-support": { plural: "Participants", one: "participant", contact: "Emergency contact" },
};

type View = { kind: "list" } | { kind: "add"; id: string } | { kind: "edit"; person: Person };

function birthDate(text: string): string {
  // The date is a plain calendar date, so show it in UTC (local time zones would shift it by a day).
  return new Date(`${text}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", dateStyle: "medium" });
}

const byName = (a: Person, b: Person) =>
  a.lastName.localeCompare(b.lastName, undefined, { sensitivity: "base" }) ||
  a.firstName.localeCompare(b.firstName, undefined, { sensitivity: "base" });

/*
  The People module: the list of the people the organization cares for, with add, edit, archive and restore.
  The list follows the database live (onSnapshot), so a change shows up as soon as it is saved on this device,
  and carries a "Saving…" tag until the server has confirmed it.
*/
export default function People() {
  const { organization } = useAuth();
  const orgId = organization?.id;
  const words = WORDS[organization?.type ?? "childcare"];

  const [people, setPeople] = useState<Person[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState("");
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<View>({ kind: "list" });
  const [showArchived, setShowArchived] = useState(false);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!firebase || !orgId) return;
    setStatus("loading");
    setSlow(false);
    // If we hear nothing for a while (for example offline with nothing saved on this device) say so instead of spinning forever.
    const timer = setTimeout(() => setSlow(true), 8000);
    const unsubscribe = onSnapshot(
      collection(firebase.db, "organizations", orgId, "people"),
      (snapshot) => {
        clearTimeout(timer);
        const next: Person[] = [];
        let unreadable = 0;
        for (const document of snapshot.docs) {
          const person = parsePerson(document.id, document.data(), document.metadata.hasPendingWrites);
          if (person) next.push(person);
          else unreadable += 1;
        }
        setPeople(next.sort(byName));
        setSkipped(unreadable);
        setStatus("ready");
      },
      (error) => {
        clearTimeout(timer);
        setLoadError(authErrorMessage(error));
        setStatus("error");
      },
    );
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [orgId, attempt]);

  const active = useMemo(() => people.filter((person) => !person.archived), [people]);
  const archived = useMemo(() => people.filter((person) => person.archived), [people]);

  if (!firebase || !orgId) return <p className="text-lg">This isn't available right now. Please try again later.</p>;
  const db = firebase.db;

  async function toggleArchived(person: Person) {
    setBusyId(person.id);
    setRowErrors((current) => ({ ...current, [person.id]: "" }));
    try {
      await setPersonArchived(db, orgId!, person.id, !person.archived);
    } catch (error: unknown) {
      setRowErrors((current) => ({ ...current, [person.id]: authErrorMessage(error) }));
    } finally {
      setBusyId(null);
    }
  }

  if (view.kind !== "list") {
    const editing = view.kind === "edit" ? view.person : undefined;
    return (
      <div>
        <h2 className="text-2xl font-extrabold tracking-tight">
          {editing ? `Edit ${editing.firstName} ${editing.lastName}` : `Add a ${words.one}`}
        </h2>
        <div className="mt-6">
          <PersonForm
            key={view.kind === "add" ? view.id : view.person.id}
            contactLabel={words.contact}
            person={editing}
            onSave={async (details) => {
              if (view.kind === "add") await addPerson(db, orgId, view.id, details);
              else await updatePerson(db, orgId, view.person.id, details);
              setView({ kind: "list" });
            }}
            onCancel={() => setView({ kind: "list" })}
          />
        </div>
      </div>
    );
  }

  const shown = showArchived ? people : active;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-extrabold tracking-tight">{words.plural}</h2>
        <button
          type="button"
          onClick={() => setView({ kind: "add", id: newPersonId(db, orgId) })}
          className="rounded-full bg-ink px-5 py-2.5 font-bold text-paper"
        >
          Add a {words.one}
        </button>
      </div>

      {status === "loading" ? (
        <p className="mt-6 text-lg text-ink-soft" role="status">
          {slow ? "Still loading. Check your internet connection." : "Loading…"}
        </p>
      ) : null}

      {status === "error" ? (
        <div role="alert" className="mt-6 space-y-3">
          <p className="text-lg">{loadError}</p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="rounded-full border-2 border-ink px-5 py-2.5 font-bold">
            Try again
          </button>
        </div>
      ) : null}

      {status === "ready" ? (
        <>
          {skipped > 0 ? (
            <p role="status" className="mt-4 rounded-xl border-2 border-line px-4 py-3 text-ink-soft">
              {skipped} {skipped === 1 ? "record" : "records"} couldn't be read and {skipped === 1 ? "is" : "are"} not shown. Please contact us if this keeps happening.
            </p>
          ) : null}

          {archived.length > 0 ? (
            <label className="mt-4 flex items-center gap-3 text-lg">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="size-5" />
              Show archived ({archived.length})
            </label>
          ) : null}

          {shown.length === 0 ? (
            <p className="mt-6 text-lg text-ink-soft">
              {people.length === 0 ? `No ${words.plural.toLowerCase()} yet. Add the first one.` : `No active ${words.plural.toLowerCase()}.`}
            </p>
          ) : (
            <ul className="mt-6 space-y-4">
              {shown.map((person) => (
                <li key={person.id} className={`rounded-2xl border-2 border-line p-5 ${person.archived ? "bg-accent-tint/40" : "bg-white"}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xl font-extrabold">
                        {person.firstName} {person.lastName}
                        {person.archived ? <span className="ml-3 rounded-full bg-line px-3 py-1 text-base font-bold">Archived</span> : null}
                        {person.pending ? <span className="ml-3 rounded-full bg-line px-3 py-1 text-base font-bold">Saving…</span> : null}
                      </p>
                      <p className="mt-1 text-ink-soft">Born {birthDate(person.dateOfBirth)}</p>
                      <p className="mt-2">
                        <span className="font-bold">{words.contact}:</span> {person.contactFirstName} {person.contactLastName}
                      </p>
                      <p className="text-ink-soft">
                        {formatStoredPhone(person.contactPhone)}
                        {person.contactEmail ? <> · {person.contactEmail}</> : null}
                      </p>
                    </div>
                    <div className="flex gap-3">
                      <button type="button" onClick={() => setView({ kind: "edit", person })} className="rounded-full border-2 border-ink px-4 py-2 font-bold">
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleArchived(person)}
                        disabled={busyId === person.id}
                        className="rounded-full border-2 border-ink px-4 py-2 font-bold disabled:opacity-60"
                      >
                        {person.archived ? "Restore" : "Archive"}
                      </button>
                    </div>
                  </div>
                  {rowErrors[person.id] ? (
                    <p role="alert" className="mt-3 font-medium text-red-900">
                      {rowErrors[person.id]}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </div>
  );
}
