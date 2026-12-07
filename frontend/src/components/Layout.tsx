import { Outlet, ScrollRestoration } from "react-router";
import Header from "./Header.tsx";
import Footer from "./Footer.tsx";

/*
  `minimal` is for the signed-in app: no marketing links in the header, a slim footer, and the logo links
  back into the app. The router decides which pages get it (see main.tsx).
*/
export default function Layout({ minimal = false }: { minimal?: boolean }) {
  return (
    <div className="flex min-h-screen flex-col">
      {/* Skip link: hidden until a keyboard user presses Tab, then lets them jump past the navigation. */}
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-ink focus:px-4 focus:py-2 focus:text-paper"
      >
        Skip to content
      </a>
      <Header minimal={minimal} />
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <Footer minimal={minimal} />
      {/* Scrolls back to the top when you move to a new page */}
      <ScrollRestoration />
    </div>
  );
}
