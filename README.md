# CareForAll

A web app that replaces paper logging at care organizations: attendance, daily activity notes and family updates. Childcare first, then senior care and adult disability support.

**Live site:** https://frontend-pink-eight-29.vercel.app

This is a learning project and it is early. The README says plainly what works today and what does not.

## What works today

- **Marketing site:** a home page ("Who do you care for?") and one page per care type (`/childcare`, `/senior-care`, `/disability-support`), with real photos (credits are on the pages and in `frontend/src/assets/photos/CREDITS.md`).
- **Accounts:** sign up and sign in with email and password or Google (the owner reports email sign-in works; the Google round trip is not independently verified), an account page, sign out, and password reset on our own pages (`/forgot-password`, `/reset-password`).
- **Organizations and modules** (branch `feat/org-registration`, not merged yet): a new account registers its organization (name and kind of care) at `/organization/new`, then lands in the signed-in app at `/app`, whose menu is built from the modules its organization has turned on (two placeholder modules for now). Only the owner exists; staff are not built.
- **Privacy page** (`/privacy`) describing what the site really collects today.
- **Early access form** (`/early-access`): the form exists, but it is **not connected to anything yet**. Its submit button is disabled and a notice says so.

## What is not built yet

Attendance, child profiles, staff and invites, offline kiosk check-in, voice logging and pattern-change alerts are planned, not built. The two modules in the app are placeholders. There is no backend yet (a Java Spring Boot backend is planned). Today the browser talks directly to Firebase, and Firestore security rules protect the data.

## Stack

| Layer | Choice |
| --- | --- |
| Frontend | React 19, TypeScript 7 (strict), Vite 8, React Router 8 (single-page app) |
| Styling | Tailwind CSS 4 (design tokens in `frontend/src/index.css`) |
| Accounts and data | Firebase Authentication and Firestore |
| Hosting | Vercel (redeploys when `main` changes) |

Dependency versions are pinned exactly (no `^`).

## Run the frontend

Requires Node.js 22.22 or newer.

```bash
cd frontend
npm install
npm run dev
```

Then open the local address Vite prints (usually http://localhost:5173). The marketing pages work without any setup.

### Turn on sign-in locally

Sign-in needs a Firebase project. Without one, the site still works and the sign-in pages say sign-in is not available.

1. In the Firebase console, create a project, add a web app, enable Authentication (email and password, Google) and create a Firestore database.
2. Copy `frontend/.env.example` to `frontend/.env.local` and fill in the four `VITE_FIREBASE_*` values from the web app's config. `.env.local` is git-ignored.
3. Publish the rules: paste `firestore.rules` into Firebase console, Firestore Database, Rules, Publish. Rules are not deployed by git.

Those four values are **public by design**. The `VITE_` prefix is what makes Vite put them in the browser JavaScript, and the Firebase web SDK needs them there. They identify the project; they do not grant access. The security rules do that.

Local development and production currently share one Firebase project. To use local emulators instead, install the Firebase CLI and Java, start the Auth (port 9099) and Firestore (port 8080) emulators (settings are in `firebase.json`), and set `VITE_USE_FIREBASE_EMULATORS=true` in `.env.local`. That flag is ignored in production builds.

## Commands

Run these in `frontend/`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run typecheck` | Check types (`tsc -b`) |
| `npm run build` | Type check, then build to `dist/`. A type error fails the build, so it also blocks a deploy |
| `npm run preview` | Serve the built `dist/` locally |

There are no automated tests yet.

## Repository layout

```text
frontend/        the React app (src/pages, src/components, src/auth, src/lib, src/data)
firestore.rules  Firestore security rules (published by hand in the Firebase console)
firebase.json    local emulator settings
CLAUDE.md        project handoff: current state, decisions log, progress log
LOG.md           build journal in plain language
```

A `backend/` folder will be added when the Spring Boot work starts.

## Deploys

Vercel runs `npm run build` for the frontend. `frontend/vercel.json` rewrites every path to `index.html`, which React Router needs so that refreshing `/senior-care` works. In Vercel, set the four `VITE_FIREBASE_*` variables for Production and Preview, and leave `VITE_USE_FIREBASE_EMULATORS` unset. In the Firebase console, Authentication, Settings, Authorized domains must include `localhost` and the Vercel domain.

## Working on it

- One branch per addition, named `type/short-description` (for example `feat/password-reset`).
- Commit messages are a single Conventional Commits line (`feat:`, `fix:`, `docs:`, and so on).
- Open a pull request and **squash merge** it into `main`.
- Never commit secrets. Use `.env.example` for templates.
- Update `CLAUDE.md` and `LOG.md` in the same change as the work they describe.
