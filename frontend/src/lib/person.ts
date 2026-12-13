import { interpretTypedPhone, isEmailShaped, maxNationalDigits, nationalDigits, toStoredPhone, tooManyDigits } from "./contact.ts";
import { dialCodeOf } from "./countries.ts";

export const NAME_MAX = 50; // keep in sync with firestore.rules
export const EARLIEST_BIRTH_YEAR = 1900; // keep in sync with firestore.rules

/** What we store about a person and their contact. The phone is in stored form ("+12069871243"). */
export interface PersonDetails {
  firstName: string;
  lastName: string;
  dateOfBirth: string; // YYYY-MM-DD
  contactFirstName: string;
  contactLastName: string;
  contactPhone: string;
  contactEmail?: string;
}

export interface Person extends PersonDetails {
  id: string;
  archived: boolean;
  /** True while a change is only saved on this device and not yet confirmed by the server. */
  pending: boolean;
}

/** The form's fields exactly as typed (phone and email are text, email may be empty). */
export interface PersonForm {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  contactFirstName: string;
  contactLastName: string;
  contactCountry: string; // the picker's country id ("US"), "" for Other
  contactPhone: string; // the number as typed, without the country code
  contactEmail: string;
}

export type FieldErrors = Partial<Record<keyof PersonForm, string>>;
export type Validation = { ok: true; details: PersonDetails } | { ok: false; errors: FieldErrors };

/* Today's date as YYYY-MM-DD in UTC, because firestore.rules compares birth dates with the server's UTC time. */
export function todayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function isRealPastDate(text: string, today: string): boolean {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(text)) return false;
  const [year, month, day] = text.split("-").map(Number) as [number, number, number];
  if (year < EARLIEST_BIRTH_YEAR) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  // A date such as 2020-02-30 rolls over into March, so it will not read back the same.
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real && text <= today;
}

function phoneProblem(code: string, text: string): string {
  if (nationalDigits(text).length === 0) return "Please enter a phone number.";
  if (tooManyDigits(code, text)) {
    return code === "1"
      ? "That has too many digits. A US or Canada number is exactly 10: a 3-digit area code and 7 more."
      : `That has too many digits. After +${code} there can be at most ${maxNationalDigits(code)}.`;
  }
  if (code === "1") return "US and Canada numbers are exactly 10 digits: a 3-digit area code (not starting with 0 or 1) and 7 more.";
  if (code === "") return "Choose the country, or start the number with + and its country code.";
  return "That doesn't look like a complete phone number. Including the country code it should be 8 to 15 digits.";
}

function nameProblem(value: string, label: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return `Please enter ${label}.`;
  if (trimmed.length > NAME_MAX) return `Please keep ${label} to ${NAME_MAX} characters or fewer.`;
  return null;
}

/*
  Checks what was typed. Either returns clean details ready to save (names trimmed, phone in stored form,
  email left out when empty) or says what is wrong with each field. Nothing is saved from here.
*/
export function validateDetails(form: PersonForm, today: string = todayUtc()): Validation {
  const errors: FieldErrors = {};
  const names: [keyof PersonForm, string][] = [
    ["firstName", "a first name"],
    ["lastName", "a last name"],
    ["contactFirstName", "the contact's first name"],
    ["contactLastName", "the contact's last name"],
  ];
  for (const [field, label] of names) {
    const problem = nameProblem(form[field], label);
    if (problem) errors[field] = problem;
  }
  if (!isRealPastDate(form.dateOfBirth, today)) {
    errors.dateOfBirth = "Please choose a real date of birth that is not in the future.";
  }
  // Work out what was meant first (a pasted "+44 ..." brings its own country), then check it strictly.
  const typed = interpretTypedPhone(dialCodeOf(form.contactCountry), form.contactPhone);
  const phone = toStoredPhone(typed.code, typed.text);
  if (!phone) errors.contactPhone = phoneProblem(typed.code, typed.text);
  const email = form.contactEmail.trim();
  if (email.length > 0 && !isEmailShaped(email)) {
    errors.contactEmail = "That doesn't look like an email address (for example name@example.com).";
  }
  if (Object.keys(errors).length > 0 || !phone) return { ok: false, errors };

  return {
    ok: true,
    details: {
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      dateOfBirth: form.dateOfBirth,
      contactFirstName: form.contactFirstName.trim(),
      contactLastName: form.contactLastName.trim(),
      contactPhone: phone,
      ...(email.length > 0 ? { contactEmail: email } : {}),
    },
  };
}

/*
  Turns a stored document into a Person we can show, or null if it is not one. The database is outside our
  control (someone could have edited it by hand), so we check types instead of assuming; the list skips
  records that return null and says how many it skipped.
*/
export function parsePerson(id: string, data: Record<string, unknown> | undefined, pending = false): Person | null {
  if (!data) return null;
  const { firstName, lastName, dateOfBirth, contactFirstName, contactLastName, contactPhone, contactEmail, archived } = data;
  if (
    typeof firstName !== "string" || firstName.length === 0 ||
    typeof lastName !== "string" || lastName.length === 0 ||
    typeof dateOfBirth !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(dateOfBirth) ||
    typeof contactFirstName !== "string" || contactFirstName.length === 0 ||
    typeof contactLastName !== "string" || contactLastName.length === 0 ||
    typeof contactPhone !== "string" || !/^\+[0-9]{8,15}$/.test(contactPhone) ||
    typeof archived !== "boolean"
  ) {
    return null;
  }
  return {
    id,
    firstName,
    lastName,
    dateOfBirth,
    contactFirstName,
    contactLastName,
    contactPhone,
    ...(typeof contactEmail === "string" && contactEmail.length > 0 ? { contactEmail } : {}),
    archived,
    pending,
  };
}
