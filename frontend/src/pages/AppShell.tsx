import { Component, Suspense, type ReactNode } from "react";
import { Link, Navigate, NavLink, Outlet, useParams } from "react-router";
import { useAuth } from "../auth/AuthContext.tsx";
import { isModuleId, moduleRegistry } from "../data/modules.ts";
import { accentStyle, findOrgType } from "../data/orgTypes.ts";

function Notice({ children }: { children: ReactNode }) {
  return <section className="mx-auto max-w-3xl space-y-4 px-5 py-16">{children}</section>;
}

/*
  If one module crashes (a bug, or its code failed to download), only that module's area shows this
  message; the rest of the app keeps working. A failed download is remembered by the browser, so
  "try again" has to reload the page.
*/
class ModuleErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("A module failed to load or crashed:", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="space-y-3">
        <p className="text-lg">This part of the app couldn't load. Check your connection and reload the page.</p>
        <button type="button" onClick={() => window.location.reload()} className="rounded-full border-2 border-ink px-5 py-2.5 font-bold">
          Reload
        </button>
      </div>
    );
  }
}

/*
  The signed-in part of the app, at /app. It decides what the person is allowed to see (signed in, has an
  organization) and builds the navigation from the modules their organization has turned on.
*/
export default function AppShell() {
  const { status, user, organization, orgStatus, orgError, reloadOrganization } = useAuth();

  if (status === "loading" || (status === "signed-in" && orgStatus === "loading")) {
    return <Notice><p>Loading…</p></Notice>;
  }
  if (status === "unavailable") {
    return <Notice><p role="alert">This isn't available right now. Please try again later.</p></Notice>;
  }
  if (status !== "signed-in" || !user) return <Navigate to="/sign-in" replace />;
  if (orgStatus === "none") return <Navigate to="/organization/new" replace />;
  if (orgStatus !== "ready" || !organization) {
    return (
      <Notice>
        <p role="alert" className="text-lg">
          {orgStatus === "error" ? orgError : "We couldn't open your organization. Please try again, and contact us if it keeps happening."}
        </p>
        <button type="button" onClick={reloadOrganization} className="rounded-full border-2 border-ink px-5 py-2.5 font-bold">
          Try again
        </button>
      </Notice>
    );
  }

  const orgType = findOrgType(organization.type);
  return (
    <div style={orgType ? accentStyle(orgType) : undefined}>
      <div className="border-b border-line bg-accent-tint">
        <div className="mx-auto max-w-6xl px-5 py-6">
          <p className="font-bold text-accent-deep">{orgType?.who ?? organization.type}</p>
          <h1 className="text-3xl font-extrabold tracking-tight">{organization.name}</h1>
          <nav aria-label="Your organization" className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-lg">
            {organization.modules.map((id) => (
              <NavLink
                key={id}
                to={`/app/${id}`}
                className="py-1 font-medium text-ink-soft underline-offset-8 hover:text-ink aria-[current=page]:font-bold aria-[current=page]:text-ink aria-[current=page]:underline"
              >
                {moduleRegistry[id].label[organization.type]}
              </NavLink>
            ))}
            <Link to="/account" className="py-1 font-medium text-ink-soft underline-offset-8 hover:text-ink hover:underline">
              Account
            </Link>
          </nav>
        </div>
      </div>
      <div className="mx-auto max-w-6xl px-5 py-10">
        <Outlet />
      </div>
    </div>
  );
}

// /app on its own: go to the first module this organization has turned on.
export function AppHome() {
  const { organization } = useAuth();
  const first = organization?.modules[0];
  if (first) return <Navigate to={`/app/${first}`} replace />;
  return <p className="text-lg">No tools are turned on for your organization yet.</p>;
}

// /app/<module>: shows one module, but only if it exists in the code AND this organization has it turned on.
export function ModulePage() {
  const { moduleId } = useParams();
  const { organization } = useAuth();
  if (!organization) return null;
  if (!isModuleId(moduleId) || !organization.modules.includes(moduleId)) {
    return (
      <div className="space-y-3">
        <p className="text-lg">That page isn't available for your organization.</p>
        <Link to="/app" className="font-bold underline underline-offset-4">
          Back to your overview
        </Link>
      </div>
    );
  }
  const { Page } = moduleRegistry[moduleId];
  return (
    <ModuleErrorBoundary key={moduleId}>
      <Suspense fallback={<p>Loading…</p>}>
        <Page />
      </Suspense>
    </ModuleErrorBoundary>
  );
}
