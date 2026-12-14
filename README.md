# CareForAll

A web app that replaces paper logging at care organizations: attendance, daily activity notes and family updates. Childcare first, then senior care and adult disability support.

**Live site:** https://frontend-pink-eight-29.vercel.app

This is a learning project and it is early. The README says plainly what works today and what does not.

## What works today

- **Marketing site:** a home page ("Who do you care for?") and one page per care type (`/childcare`, `/senior-care`, `/disability-support`), with real photos (credits are on the pages and in `frontend/src/assets/photos/CREDITS.md`).
- **Accounts:** sign up and sign in with email and password or Google (the owner reports email sign-in works; the Google round trip is not independently verified), an account page, sign out, and password reset on our own pages (`/forgot-password`, `/reset-password`).
- **Organizations and modules:** a new account registers its organization (name and kind of care) at `/organization/new`, then lands in the signed-in app at `/app`, whose menu is built from the modules its organization has turned on (Overview is a placeholder; People is real, see below). Only the owner exists; staff are not built.
- **Java backend skeleton** (branch `feat/backend-skeleton`, runs on my machine only): a Spring Boot service in `backend/` that checks the caller's Firebase sign-in token and answers `GET /api/health`, `GET /api/me` and `GET /api/organization`, and (branch `feat/backend-log-interpreter`) `POST /api/logs/parse`, which turns a typed or dictated note into proposed log entries, and (branch `feat/backend-insights`) `GET /api/insights`, calm observations about changes in a person's logged notes, naps and attendance. The live site does not use it yet.
- **People** (branch `feat/child-profiles`, not merged yet): the owner can add, edit, archive and restore the people the organization cares for (children, residents or participants) and one contact for each (name, phone with country code, optional email). Phone numbers and emails are checked in the browser and again by the security rules. Nothing can be deleted yet.
- **Shared tablets** (branch `feat/kiosk-pairing`): a tablet opens `/kiosk`, shows a pairing code, the owner approves it in the Check-in page, and the tablet shows the roster (first names and last initials only). Tablets can be removed at any time.
- **Daily log** (branch `feat/activity-logging`): type a note, press Interpret and the backend suggests entries (person, kind, how it went, nap minutes); you fix them and press Save. You can also add an entry by hand, which works even when the backend is down. Needs `VITE_API_URL` pointing at the backend for the suggestions.
- **Patterns** (branch `feat/pattern-insights`): a screen with calm observations per person, worked out by the backend from the log and check-ins: more concerning notes than usual, shorter naps, fewer days here. Always shown as observations, never as a conclusion. Needs about five weeks of history and the hosted backend.
- **Dictation** (branch `feat/voice-logging`): a Dictate button in the Daily log turns speech into text in the same note box, using the browser's own speech service (Chrome, Edge, Safari; the screen explains that the voice goes to the browser maker). Nothing of your voice reaches or is stored by CareForAll.
- **Check-in** (branch `feat/check-in`): tap a name on the shared tablet to check someone in or out (it keeps working offline and sends taps when the connection returns), and the owner sees who is here today and can check people in or out by hand.
- **Privacy page** (`/privacy`) describing what the site really collects today.
- **Early access form** (`/early-access`): the form exists, but it is **not connected to anything yet**. Its submit button is disabled and a notice says so.

## What is not built yet

Staff and invites, deleting a person for good, are planned, not built. The Overview module is a placeholder. The backend is only a skeleton and is not hosted anywhere, so the live site does not use it. Today the browser talks directly to Firebase, and Firestore security rules protect the data. Check-in and voice logging are the next two features (see `CLAUDE.md`).

## Stack

| Layer | Choice |
| --- | --- |
| Frontend | React 19, TypeScript 7 (strict), Vite 8, React Router 8 (single-page app) |
| Styling | Tailwind CSS 4 (design tokens in `frontend/src/index.css`) |
| Accounts and data | Firebase Authentication and Firestore |
| Backend | Java 25, Spring Boot 4.2.0, Maven (wrapper pinned to 3.10.0), Firebase Admin SDK 9.12.0 |
| Hosting | Vercel for the frontend (redeploys when `main` changes). The backend is not hosted yet |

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

## Run the backend

Needs Java 25 (the Maven wrapper downloads Maven itself). The backend reads Firestore and checks sign-in tokens through Firebase, so for local work it talks to the **emulators**, never the real project.

Run the tests from the repo root. This starts the emulators, runs all the tests (the original 32 plus the interpreter's), then stops them:

```bash
npx firebase-tools emulators:exec --only auth,firestore --project demo-backend-test "cd backend && ./mvnw -B test"
```

Without the emulators, `./mvnw test` still runs, but the two emulator test classes are skipped (22 tests run, 10 skipped).

Run the service itself (emulators started in another terminal with `npx firebase-tools emulators:start --only auth,firestore --project demo-backend-test`):

```bash
cd backend && ./mvnw -B package -DskipTests
FIREBASE_PROJECT_ID=demo-backend-test FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 java -jar target/careforall-api-0.1.0.jar
```

It listens on port 8081. Settings (environment variables): `FIREBASE_PROJECT_ID` (required), `CAREFORALL_ENV` (`local` by default; with `prod` the service refuses to start if an emulator variable is set), `CAREFORALL_CORS_ORIGINS` (default `http://localhost:5173`). In production it will also need a Google service-account key; that is a secret and never goes in git. Hosting is not decided yet.

## Commands (frontend)

Run these in `frontend/`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run typecheck` | Check types (`tsc -b`) |
| `npm run build` | Type check, then build to `dist/`. A type error fails the build, so it also blocks a deploy |
| `npm run preview` | Serve the built `dist/` locally |

The frontend has no unit tests yet. The security rules and the browser-side pairing code have automated tests in `rules-tests/` (they run against the local emulator, never the real project):

```bash
cd rules-tests && npm ci && cd ..
npx firebase-tools emulators:exec --only firestore --project demo-rules-test "cd rules-tests && npm test"
```

The backend has its own tests (see above).

## Repository layout

```text
frontend/        the React app (src/pages, src/components, src/auth, src/lib, src/data)
backend/         the Java Spring Boot API (src/main/java/app/careforall/api, tests in src/test)
architecture/    how data flows, as Mermaid diagrams, with built and planned marked (see its README)
firestore.rules  Firestore security rules (published by hand in the Firebase console)
rules-tests/     automated tests for the rules and the browser-side pairing code (emulator only)
firebase.json    local emulator settings
CLAUDE.md        project handoff: current state, decisions log, progress log
LOG.md           build journal in plain language
```

## Deploys

Vercel runs `npm run build` for the frontend. `frontend/vercel.json` rewrites every path to `index.html`, which React Router needs so that refreshing `/senior-care` works. In Vercel, set the four `VITE_FIREBASE_*` variables for Production and Preview, and leave `VITE_USE_FIREBASE_EMULATORS` unset. In the Firebase console, Authentication, Settings, Authorized domains must include `localhost` and the Vercel domain.

## Working on it

- One branch per addition, named `type/short-description` (for example `feat/password-reset`).
- Commit messages are a single Conventional Commits line (`feat:`, `fix:`, `docs:`, and so on).
- Open a pull request and **squash merge** it into `main`.
- Never commit secrets. Use `.env.example` for templates.
- Update `CLAUDE.md` and `LOG.md` in the same change as the work they describe.
