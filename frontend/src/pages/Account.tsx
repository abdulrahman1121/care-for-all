import { Link, Navigate } from "react-router";
import { useAuth } from "../auth/AuthContext.tsx";
import { findOrgType } from "../data/orgTypes.ts";
import { AuthCard, FormError } from "../components/AuthBits.tsx";

export default function Account() {
  const { status, user, organization, orgStatus, orgError, reloadOrganization, signOut } = useAuth();

  if (status === "loading") return <AuthCard title="Your account"><p>Loading…</p></AuthCard>;
  if (status !== "signed-in" || !user) return <Navigate to="/sign-in" replace />;

  return (
    <AuthCard title="Your account">
      <dl className="space-y-4">
        <div>
          <dt className="font-bold">Email</dt>
          <dd className="text-ink-soft">{user.email ?? "Signed in with Google"}</dd>
        </div>
        <div>
          <dt className="font-bold">Organization</dt>
          <dd className="text-ink-soft">
            {orgStatus === "loading" && "Loading…"}
            {orgStatus === "ready" && organization && `${organization.name} (${findOrgType(organization.type)?.who ?? organization.type})`}
            {orgStatus === "none" && "Not registered yet"}
            {(orgStatus === "error" || orgStatus === "broken") && "Couldn't load"}
          </dd>
        </div>
      </dl>

      {orgStatus === "none" && (
        <Link to="/organization/new" className="inline-block rounded-full bg-ink px-6 py-3 font-bold text-paper">
          Register your organization
        </Link>
      )}
      {orgStatus === "ready" && (
        <Link to="/app" className="inline-block rounded-full bg-ink px-6 py-3 font-bold text-paper">
          Go to your app
        </Link>
      )}
      {(orgStatus === "error" || orgStatus === "broken") && (
        <div className="space-y-3">
          <FormError message={orgStatus === "error" ? orgError : "We couldn't open your organization. Please try again."} />
          <button type="button" onClick={reloadOrganization} className="rounded-full border-2 border-ink px-5 py-2.5 font-bold">
            Try again
          </button>
        </div>
      )}

      <button type="button" onClick={() => void signOut().catch(() => undefined)} className="rounded-full border-2 border-ink px-6 py-3 font-bold">
        Sign out
      </button>
    </AuthCard>
  );
}
