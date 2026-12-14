import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import "./index.css";
import Layout from "./components/Layout.tsx";
import Home from "./pages/Home.tsx";
import OrgPage from "./pages/OrgPage.tsx";
import NotFound from "./pages/NotFound.tsx";
import SignIn from "./pages/SignIn.tsx";
import SignUp from "./pages/SignUp.tsx";
import Account from "./pages/Account.tsx";
import Privacy from "./pages/Privacy.tsx";
import EarlyAccess from "./pages/EarlyAccess.tsx";
import ForgotPassword from "./pages/ForgotPassword.tsx";
import ResetPassword from "./pages/ResetPassword.tsx";
import RegisterOrganization from "./pages/RegisterOrganization.tsx";
import AppShell, { AppHome, ModulePage } from "./pages/AppShell.tsx";
import { AuthProvider } from "./auth/AuthContext.tsx";

/*
  The router maps URLs to pages.
  - Layout wraps every page (header + footer), and <Outlet /> inside it shows the matched child page.
  - "/app" is the signed-in app: AppShell checks who you are and builds the menu from your organization's
    modules, and each module is a child route (/app/overview, /app/people, ...).
  - ":orgSlug" is a URL parameter: /childcare, /senior-care and /disability-support all use OrgPage,
    which reads the slug and looks up that org's data.
  - "*" catches any URL we haven't built yet.
*/
const router = createBrowserRouter([
  {
    // Marketing and sign-in pages: the full header and footer.
    element: <Layout />,
    children: [
      { path: "/", element: <Home /> },
      { path: "/sign-in", element: <SignIn /> },
      { path: "/sign-up", element: <SignUp /> },
      { path: "/privacy", element: <Privacy /> },
      { path: "/early-access", element: <EarlyAccess /> },
      { path: "/forgot-password", element: <ForgotPassword /> },
      { path: "/reset-password", element: <ResetPassword /> },
      { path: "/:orgSlug", element: <OrgPage /> },
      { path: "*", element: <NotFound /> },
    ],
  },
  {
    // The shared-tablet screen: no header or footer, and its own anonymous sign-in (loaded only when opened).
    path: "/kiosk",
    lazy: async () => ({ Component: (await import("./pages/Kiosk.tsx")).default }),
  },
  {
    // The signed-in app: no marketing links, a slim footer.
    element: <Layout minimal />,
    children: [
      { path: "/account", element: <Account /> },
      { path: "/organization/new", element: <RegisterOrganization /> },
      {
        path: "/app",
        element: <AppShell />,
        children: [
          { index: true, element: <AppHome /> },
          { path: ":moduleId", element: <ModulePage /> },
        ],
      },
    ],
  },
], { basename: import.meta.env.BASE_URL });

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error('Could not find <div id="root"> in index.html');

createRoot(rootElement).render(
  <StrictMode>
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>
);
