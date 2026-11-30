import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { useAuth } from "../auth/AuthContext.tsx";
import { authErrorMessage } from "../lib/authErrors.ts";
import { AuthCard, FormError, inputClass } from "../components/AuthBits.tsx";

type Phase = "checking" | "invalid" | "ready" | "done";

/*
  The page the emailed link opens: /reset-password?mode=resetPassword&oobCode=...
  The code is checked first, so an expired or already-used link is explained before anyone types a password.
*/
export default function ResetPassword() {
  const [params] = useSearchParams();
  const mode = params.get("mode");
  const code = params.get("oobCode") ?? "";
  // key: if the address changes while this page is open (back button), start over with the new link.
  return <ResetPasswordFlow key={`${mode}:${code}`} mode={mode} code={code} />;
}

function ResetPasswordFlow({ mode, code }: { mode: string | null; code: string }) {
  const { status, checkResetCode, confirmReset } = useAuth();
  const hasLink = mode === "resetPassword" && code.length > 0;

  const [phase, setPhase] = useState<Phase>(hasLink ? "checking" : "invalid");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!hasLink || status === "unavailable") return;
    let cancelled = false;
    checkResetCode(code)
      .then((address) => {
        if (cancelled) return;
        setEmail(address);
        setPhase("ready");
      })
      .catch(() => {
        if (!cancelled) setPhase("invalid");
      });
    return () => {
      cancelled = true;
    };
  }, [hasLink, code, status, checkResetCode]);

  if (status === "unavailable") {
    return (
      <AuthCard title="Choose a new password">
        <FormError message="Password reset isn't available right now. Please try again later." />
      </AuthCard>
    );
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (password !== again) {
      setError("The two passwords don't match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await confirmReset(code, password);
      setPhase("done");
    } catch (err) {
      const message = authErrorMessage(err);
      setError(message);
      // If the link died while the form was open, there is nothing left to retry with.
      if (message.startsWith("This link has expired")) setPhase("invalid");
    } finally {
      setBusy(false);
    }
  }

  if (phase === "checking") {
    return (
      <AuthCard title="Choose a new password">
        <p>Checking your link…</p>
      </AuthCard>
    );
  }

  if (phase === "invalid") {
    return (
      <AuthCard title="This link can't be used">
        <p className="rounded-xl border-2 border-line bg-white px-4 py-3">
          This link is not valid, has expired, or was already used. Reset links only work once.
        </p>
        <p>
          <Link to="/forgot-password" className="font-bold underline underline-offset-4">
            Request a new link
          </Link>
        </p>
      </AuthCard>
    );
  }

  if (phase === "done") {
    return (
      <AuthCard title="Password changed">
        <p role="status" className="rounded-xl border-2 border-line bg-white px-4 py-3">
          Your password was changed. You can sign in with the new one now.
        </p>
        <Link to="/sign-in" className="inline-block rounded-full bg-ink px-6 py-3 font-bold text-paper">
          Go to sign in
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Choose a new password">
      <p className="text-ink-soft">
        Choose a new password for <strong className="text-ink">{email}</strong>.
      </p>
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-5">
        <label className="block font-bold">
          New password
          <input type="password" required minLength={6} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
          <span className="mt-1 block text-sm font-normal text-ink-soft">At least 6 characters.</span>
        </label>
        <label className="block font-bold">
          Type it again
          <input type="password" required minLength={6} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={inputClass} />
        </label>
        <FormError message={error} />
        <button type="submit" disabled={busy} className="w-full rounded-full bg-ink px-6 py-3 text-lg font-bold text-paper disabled:opacity-60">
          {busy ? "Saving…" : "Change password"}
        </button>
      </form>
    </AuthCard>
  );
}
