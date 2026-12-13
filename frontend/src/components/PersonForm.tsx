import { useState, type FormEvent, type ReactNode } from "react";
import { authErrorMessage } from "../lib/authErrors.ts";
import { formatPhone, looksLikeMissingCountryCode, phoneDigits, toStoredPhone } from "../lib/contact.ts";
import {
  EARLIEST_BIRTH_YEAR,
  NAME_MAX,
  todayUtc,
  validateDetails,
  type FieldErrors,
  type Person,
  type PersonDetails,
  type PersonForm as Fields,
} from "../lib/person.ts";
import { FormError, inputClass } from "./AuthBits.tsx";

function Field(props: { id: string; label: string; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={props.id} className="block font-bold">
        {props.label}
      </label>
      {props.children}
      {props.hint ? <p id={`${props.id}-hint`} className="mt-1 text-ink-soft">{props.hint}</p> : null}
      {props.error ? (
        <p id={`${props.id}-error`} role="alert" className="mt-1 font-medium text-red-900">
          {props.error}
        </p>
      ) : null}
    </div>
  );
}

function empty(person?: Person): Fields {
  return {
    firstName: person?.firstName ?? "",
    lastName: person?.lastName ?? "",
    dateOfBirth: person?.dateOfBirth ?? "",
    contactFirstName: person?.contactFirstName ?? "",
    contactLastName: person?.contactLastName ?? "",
    // stored as "+12069871243"; the box shows it the way people type it, after a fixed "+"
    contactPhone: person ? formatPhone(person.contactPhone.slice(1)) : "",
    contactEmail: person?.contactEmail ?? "",
  };
}

/*
  One form for adding and for editing. It checks what was typed (validateDetails) and only calls onSave with
  clean details. Saving can still fail (offline, refused by the rules), and then the form stays open with what
  was typed and says why. The parent closes the form when onSave succeeds.
*/
export default function PersonForm(props: {
  contactLabel: string;
  person?: Person;
  onSave: (details: PersonDetails) => Promise<void>;
  onCancel: () => void;
}) {
  const [fields, setFields] = useState<Fields>(() => empty(props.person));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState(false);

  function set<K extends keyof Fields>(key: K, value: Fields[K]) {
    setFields((current) => ({ ...current, [key]: value }));
  }
  const aria = (id: keyof Fields, hasHint = false) => ({
    "aria-invalid": errors[id] ? true : undefined,
    "aria-describedby": [errors[id] ? `${id}-error` : "", hasHint ? `${id}-hint` : ""].filter(Boolean).join(" ") || undefined,
  });

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return; // ignore double clicks while saving
    const result = validateDetails(fields);
    if (!result.ok) {
      setErrors(result.errors);
      setSaveError("");
      return;
    }
    setErrors({});
    setSaveError("");
    setBusy(true);
    try {
      await props.onSave(result.details);
    } catch (error: unknown) {
      let message = authErrorMessage(error);
      if (typeof error === "object" && error !== null && "code" in error && error.code === "permission-denied") {
        message += " If you already saved this, check the list before trying again.";
      }
      setSaveError(message);
      setBusy(false);
    }
  }

  const storedPhone = toStoredPhone(fields.contactPhone);
  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate className="max-w-xl space-y-5">
      <Field id="firstName" label="First name" error={errors.firstName}>
        <input id="firstName" type="text" maxLength={NAME_MAX} value={fields.firstName} onChange={(e) => set("firstName", e.target.value)} className={inputClass} {...aria("firstName")} />
      </Field>
      <Field id="lastName" label="Last name" error={errors.lastName}>
        <input id="lastName" type="text" maxLength={NAME_MAX} value={fields.lastName} onChange={(e) => set("lastName", e.target.value)} className={inputClass} {...aria("lastName")} />
      </Field>
      <Field id="dateOfBirth" label="Date of birth" error={errors.dateOfBirth}>
        <input id="dateOfBirth" type="date" min={`${EARLIEST_BIRTH_YEAR}-01-01`} max={todayUtc()} value={fields.dateOfBirth} onChange={(e) => set("dateOfBirth", e.target.value)} className={inputClass} {...aria("dateOfBirth")} />
      </Field>

      <fieldset className="space-y-5 rounded-2xl border-2 border-line p-5">
        <legend className="px-2 text-lg font-extrabold">{props.contactLabel}</legend>
        <Field id="contactFirstName" label="First name" error={errors.contactFirstName}>
          <input id="contactFirstName" type="text" maxLength={NAME_MAX} value={fields.contactFirstName} onChange={(e) => set("contactFirstName", e.target.value)} className={inputClass} {...aria("contactFirstName")} />
        </Field>
        <Field id="contactLastName" label="Last name" error={errors.contactLastName}>
          <input id="contactLastName" type="text" maxLength={NAME_MAX} value={fields.contactLastName} onChange={(e) => set("contactLastName", e.target.value)} className={inputClass} {...aria("contactLastName")} />
        </Field>
        <Field
          id="contactPhone"
          label="Phone number"
          error={errors.contactPhone}
          hint={
            <span aria-live="polite">
              Start with the country code (1 for the US and Canada).
              {storedPhone ? <> Will be saved as <strong className="text-ink">{storedPhone}</strong>.</> : null}
              {looksLikeMissingCountryCode(fields.contactPhone) ? <> No country code? US and Canada numbers start with 1.</> : null}
            </span>
          }
        >
          <div className="mt-1 flex items-center gap-2">
            <span aria-hidden="true" className="text-xl font-bold">+</span>
            <input
              id="contactPhone"
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              value={fields.contactPhone}
              onChange={(e) => set("contactPhone", formatPhone(phoneDigits(e.target.value)))}
              placeholder="1-206-987-1243"
              className={`${inputClass} !mt-0`}
              {...aria("contactPhone", true)}
            />
          </div>
        </Field>
        <Field id="contactEmail" label="Email (optional)" error={errors.contactEmail}>
          <input id="contactEmail" type="email" inputMode="email" autoComplete="email" maxLength={254} value={fields.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} className={inputClass} {...aria("contactEmail")} />
        </Field>
      </fieldset>

      {Object.keys(errors).length > 0 ? <FormError message="Please fix the highlighted fields." /> : null}
      <FormError message={saveError} />
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className="rounded-full bg-ink px-6 py-3 text-lg font-bold text-paper disabled:opacity-60">
          {busy ? "Saving…" : props.person ? "Save changes" : "Save"}
        </button>
        <button type="button" onClick={props.onCancel} disabled={busy} className="rounded-full border-2 border-ink px-6 py-3 text-lg font-bold disabled:opacity-60">
          Cancel
        </button>
      </div>
    </form>
  );
}
