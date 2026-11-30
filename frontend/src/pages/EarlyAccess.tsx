import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { findOrgType, orgTypes } from "../data/orgTypes.ts";
import { inputClass } from "../components/AuthBits.tsx";

/*
  First phase: the form exists, but it is NOT connected to anything. Submitting is disabled and a notice
  says so, because a form that looked like it worked while saving nothing would mislead visitors.
  Phase 2 (later) will store the request and replace the notice.
*/
export default function EarlyAccess() {
  const [params] = useSearchParams();
  // ?type=senior-care preselects that care type; anything unknown falls back to the first one.
  const initialType = findOrgType(params.get("type") ?? undefined)?.slug ?? orgTypes[0].slug;
  // key: when the address changes (for example with the back button), start the form fresh with the new type.
  return <EarlyAccessForm key={initialType} initialType={initialType} />;
}

function EarlyAccessForm({ initialType }: { initialType: string }) {
  const [careType, setCareType] = useState(initialType);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); // pressing Enter must never reload the page or send anything
  }

  return (
    <section className="mx-auto max-w-md px-5 py-16">
      <h1 className="text-3xl font-extrabold tracking-tight">Request early access</h1>

      <p role="status" className="mt-6 rounded-xl border-2 border-line bg-white px-4 py-3">
        <strong>Early access isn't open yet.</strong> This form doesn't send or save anything, so please check back soon.
        When requests open, we'll use your details only to contact you about early access (see our{" "}
        <Link to="/privacy" className="font-bold underline underline-offset-4">
          Privacy page
        </Link>
        ).
      </p>

      <form onSubmit={onSubmit} className="mt-8 space-y-5">
        <label className="block font-bold">
          Your name
          <input type="text" required maxLength={80} autoComplete="name" className={inputClass} />
        </label>
        <label className="block font-bold">
          Email
          <input type="email" required autoComplete="email" className={inputClass} />
        </label>
        <label className="block font-bold">
          Organization name
          <input type="text" required maxLength={80} autoComplete="organization" className={inputClass} />
        </label>
        <label className="block font-bold">
          Who do you care for?
          <select value={careType} onChange={(e) => setCareType(e.target.value)} className={inputClass}>
            {orgTypes.map((org) => (
              <option key={org.slug} value={org.slug}>
                {org.who}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          disabled
          title="Early access isn't open yet"
          className="w-full rounded-full bg-ink px-6 py-3 text-lg font-bold text-paper disabled:cursor-not-allowed disabled:opacity-50"
        >
          Request early access (not open yet)
        </button>
      </form>
    </section>
  );
}
