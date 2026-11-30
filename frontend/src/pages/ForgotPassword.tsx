import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { useAuth } from "../auth/AuthContext.tsx";
import { authErrorMessage, isAccountSpecificError } from "../lib/authErrors.ts";
import { AuthCard, FormError, inputClass } from "../components/AuthBits.tsx";

export default function ForgotPassword() {
  const { status, requestPasswordReset } = useAuth();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState(""); // set once we have "sent" (see below); empty means show the form
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (status === "unavailable") {
    return (
      <AuthCard title="Reset your password">
        <FormError message="Password reset isn't available right now. Please try again later." />
      </AuthCard>
    );
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const address = email.trim();
    setBusy(true);
    setError("");
    try {
      await requestPasswordReset(address);
      setSentTo(address);
    } catch (err) {
      // Whether an account exists must never show: for those errors we answer exactly as if it had worked.
      // Other problems (offline, too many tries, a broken setup) say nothing about any account, so we tell the truth.
      if (isAccountSpecificError(err)) setSentTo(address);
      else setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (sentTo) {
    return (
      <AuthCard title="Check your email">
        <p role="status" className="rounded-xl border-2 border-line bg-white px-4 py-3">
          If an account exists for <strong>{sentTo}</strong>, we've sent a link to reset the password. It can take a few
          minutes, so check your spam folder too.
        </p>
        <button
          type="button"
          onClick={() => setSentTo("")}
          className="font-bold underline underline-offset-4"
        >
          Use a different email
        </button>
        <p>
          <Link to="/sign-in" className="font-bold underline underline-offset-4">
            Back to sign in
          </Link>
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Reset your password">
      <p className="text-ink-soft">Enter your email and we'll send you a link to choose a new password.</p>
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-5">
        <label className="block font-bold">
          Email
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
        </label>
        <FormError message={error} />
        <button type="submit" disabled={busy} className="w-full rounded-full bg-ink px-6 py-3 text-lg font-bold text-paper disabled:opacity-60">
          {busy ? "Sending…" : "Send reset link"}
        </button>
      </form>
      <p className="text-center">
        <Link to="/sign-in" className="font-bold underline underline-offset-4">
          Back to sign in
        </Link>
      </p>
    </AuthCard>
  );
}
