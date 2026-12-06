import { useState, type FormEvent } from "react";
import { Navigate, useSearchParams } from "react-router";
import { ORG_NAME_MAX, useAuth } from "../auth/AuthContext.tsx";
import { firebase } from "../lib/firebase.ts";
import { registerOrganization } from "../lib/registerOrganization.ts";
import { authErrorMessage } from "../lib/authErrors.ts";
import { findOrgType, orgTypes } from "../data/orgTypes.ts";
import { AuthCard, FormError, inputClass } from "../components/AuthBits.tsx";

const TITLE = "Register your organization";

/*
  Every new account lands here first: the person says who they are (name and kind of care), and we
  create their organization. The outer component only decides WHICH state to show; the form itself
  is in RegisterForm below.
*/
export default function RegisterOrganization() {
  const { status, user, orgStatus, orgError, legacyOrgName, reloadOrganization } = useAuth();
  const [params] = useSearchParams();

  if (status === "loading" || (status === "signed-in" && orgStatus === "loading")) {
    return <AuthCard title={TITLE}><p>Loading…</p></AuthCard>;
  }
  if (status === "unavailable") {
    return (
      <AuthCard title={TITLE}>
        <FormError message="This isn't available right now. Please try again later." />
      </AuthCard>
    );
  }
  if (status !== "signed-in" || !user) return <Navigate to="/sign-in" replace />;
  if (orgStatus === "ready") return <Navigate to="/app" replace />;

  if (orgStatus === "error" || orgStatus === "broken") {
    return (
      <AuthCard title={TITLE}>
        <FormError
          message={orgStatus === "error" ? orgError : "We couldn't open your organization. Please try again, and contact us if it keeps happening."}
        />
        <button type="button" onClick={reloadOrganization} className="rounded-full border-2 border-ink px-5 py-2.5 font-bold">
          Try again
        </button>
      </AuthCard>
    );
  }

  // ?type=senior-care preselects that kind of care; anything else leaves it unchosen on purpose.
  const initialType = findOrgType(params.get("type") ?? undefined)?.slug ?? "";
  return (
    <RegisterForm
      key={initialType}
      uid={user.uid}
      initialType={initialType}
      initialName={legacyOrgName ?? ""}
      onRegistered={reloadOrganization}
    />
  );
}

function RegisterForm(props: { uid: string; initialType: string; initialName: string; onRegistered: () => void }) {
  const [name, setName] = useState(props.initialName);
  const [type, setType] = useState(props.initialType);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return; // ignore double clicks while the request is running
    if (!firebase) {
      setError(authErrorMessage({ code: "app/unavailable" }));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await registerOrganization(firebase.db, props.uid, { name, type });
      // Reload what the app knows about this person. The page above then redirects to /app by itself.
      // We stay "busy" because we are leaving this page.
      props.onRegistered();
    } catch (err) {
      let message = authErrorMessage(err);
      // A refused retry can mean the first try did go through but its answer got lost on the way back.
      if (typeof err === "object" && err !== null && "code" in err && err.code === "permission-denied") {
        message += " If you already registered, reload this page.";
      }
      setError(message);
      setBusy(false);
    }
  }

  return (
    <AuthCard title={TITLE}>
      <p className="text-ink-soft">Tell us who you are so we can set up the right tools for you. You can't change the kind of care later, so choose carefully.</p>
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-5">
        <label className="block font-bold">
          Organization name
          <input
            type="text"
            required
            maxLength={ORG_NAME_MAX}
            autoComplete="organization"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="block font-bold">
          Who do you care for?
          <select required value={type} onChange={(e) => setType(e.target.value)} className={inputClass}>
            <option value="" disabled>
              Choose one…
            </option>
            {orgTypes.map((org) => (
              <option key={org.slug} value={org.slug}>
                {org.who}
              </option>
            ))}
          </select>
        </label>
        <FormError message={error} />
        <button type="submit" disabled={busy} className="w-full rounded-full bg-ink px-6 py-3 text-lg font-bold text-paper disabled:opacity-60">
          {busy ? "Creating…" : "Create organization"}
        </button>
      </form>
    </AuthCard>
  );
}
