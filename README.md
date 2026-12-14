# CareForAll

A web app that replaces paper logging at care organizations: attendance, daily activity notes and family updates. Childcare first, then senior care and adult disability support.

**Live site:** https://frontend-pink-eight-29.vercel.app

This is a learning project and it is early. The README says plainly what works today and what does not.

## What works today

Merged into `main` and live on the site, unless a line says it is on a branch.

- **Marketing site:** a home page ("Who do you care for?") and one page per care type (`/childcare`, `/senior-care`, `/disability-support`), with real photos (credits are on the pages and in `frontend/src/assets/photos/CREDITS.md`).
- **Accounts:** sign up and sign in with email and password or Google (the owner reports email sign-in works; the Google round trip is not independently verified), an account page, sign out, and password reset on our own pages.
- **Organizations and modules:** a new account registers its organization (name and kind of care) and lands in the signed-in app at `/app`, whose menu is built from the modules its organization has turned on. Only the owner exists; staff are not built.
- **People:** the owner can add, edit, archive and restore the people the organization cares for (children, residents or participants) with one contact each (name, phone with a country picker, optional email). Checked in the browser and again by the security rules. Nothing can be deleted yet.
- **Java backend** (`backend/`, runs on my machine only until it is hosted, see [DEPLOY.md](DEPLOY.md)): checks the caller's Firebase sign-in token and answers `GET /api/health`, `GET /api/me`, `GET /api/organization`, `POST /api/logs/parse` (turns a note into proposed log entries) and `GET /api/insights` (calm observations about changes). It has a `Dockerfile`.

On branches, waiting for review in this order (the MVP chain, see `CLAUDE.md`, "MVP delegation"):

- **Shared tablets** (`feat/kiosk-pairing`): a tablet opens `/kiosk`, shows a pairing code, the owner approves it in the Check-in page, and the tablet shows the roster (first names and last initials only). Tablets can be removed at any time.
- **Check-in** (`feat/check-in`): tap a name on the shared tablet to check someone in or out (it keeps working offline and sends the taps when the connection returns), and the owner sees who is here today and can check people in or out by hand.
- **Daily log** (`feat/activity-logging`): type a note, press Interpret and the backend suggests entries (person, kind, how it went, nap minutes); you fix them and press Save. You can also add an entry by hand, which works even when the backend is down.
- **Dictation** (`feat/voice-logging`): a Dictate button turns speech into text in the same note box, using the browser's own speech service (Chrome, Edge, Safari; the screen explains that the voice goes to the browser maker). CareForAll never receives or stores your voice.
- **Patterns** (`feat/pattern-insights`): calm observations per person from the log and check-ins (more concerning notes than usual, shorter naps, fewer days here), always as observations, never as a conclusion. Needs about five weeks of history.
- **Shipping notes** (`feat/ship-readiness`): the backend's `Dockerfile`, `DEPLOY.md` (what to switch on and in which order) and this README.

Also on the site: a **privacy page** (`/privacy`) describing what is really collected, and an **early access form** (`/early-access`) that is **not connected to anything** (its submit button is disabled and a notice says so).

## What is not built yet

Staff accounts and invites, deleting a person for good, notifications, the early-access form's back end, hosting the backend, and a service worker so the tablet's page itself loads offline are planned, not built. The Overview module is a placeholder. **The suggestions in the Daily log and the Patterns screen need the backend to be hosted and `VITE_API_URL` set; until then they say they are not set up** (typing entries by hand works without it). The accuracy of the note interpreter and the thresholds in Patterns are first guesses that have only been tried on made-up data.

## Stack

| Layer | Choice |
| --- | --- |
| Frontend | React 19, TypeScript 7 (strict), Vite 8, React Router 8 (single-page app) |
| Styling | Tailwind CSS 4 (design tokens in `frontend/src/index.css`) |
| Accounts and data | Firebase Authentication and Firestore |
| Backend | Java 25, Spring Boot 4.2.0, Maven (wrapper pinned to 3.10.0), Firebase Admin SDK 9.12.0 |
| Hosting | Vercel for the frontend (redeploys when `main` changes). The backend is not hosted yet; it has a `Dockerfile` and [DEPLOY.md](DEPLOY.md) lists the options |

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

Run the tests from the repo root. This starts the emulators, runs all 238 tests, then stops them:

```bash
npx firebase-tools emulators:exec --only auth,firestore --project demo-backend-test "cd backend && ./mvnw -B test"
```

Without the emulators, `./mvnw test` still runs, but the two emulator test classes are skipped (some are skipped).

Run the service itself (emulators started in another terminal with `npx firebase-tools emulators:start --only auth,firestore --project demo-backend-test`):

```bash
cd backend && ./mvnw -B package -DskipTests
FIREBASE_PROJECT_ID=demo-backend-test FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 java -jar target/careforall-api-0.1.0.jar
```

It listens on port 8081 (or `PORT`). Settings (environment variables): `FIREBASE_PROJECT_ID` (required), `CAREFORALL_ENV` (`local` by default; with `prod` the service refuses to start if an emulator variable is set), `CAREFORALL_CORS_ORIGINS` (default `http://localhost:5173`). In production it also needs Google credentials (a service-account key is a secret and never goes in git). To let the local frontend call it, put `VITE_API_URL=http://localhost:8081` in `frontend/.env.local` and add your dev origin to `CAREFORALL_CORS_ORIGINS` if it is not the default. Hosting, the container image and the go-live checklist are in [DEPLOY.md](DEPLOY.md).

## Commands (frontend)

Run these in `frontend/`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run typecheck` | Check types (`tsc -b`) |
| `npm run build` | Type check, then build to `dist/`. A type error fails the build, so it also blocks a deploy |
| `npm run preview` | Serve the built `dist/` locally |

The frontend has no component tests yet. The security rules and the browser-side logic (pairing, check-in, the daily log, dictation, patterns) have automated tests in `rules-tests/` (11 suites, 282 cases; they run against the local emulator, never the real project):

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
rules-tests/     automated tests for the rules and the browser-side logic (emulator only)
DEPLOY.md        what runs where, the go-live order, the backend's settings and hosting options
firebase.json    local emulator settings
CLAUDE.md        project handoff: current state, decisions log, progress log
LOG.md           build journal in plain language
```

## Deploys

Vercel runs `npm run build` for the frontend. `frontend/vercel.json` rewrites every path to `index.html`, which React Router needs so that refreshing `/senior-care` works. In Vercel, set the four `VITE_FIREBASE_*` variables for Production and Preview, and leave `VITE_USE_FIREBASE_EMULATORS` unset. In the Firebase console, Authentication, Settings, Authorized domains must include `localhost` and the Vercel domain. For the backend features also set `VITE_API_URL` (see [DEPLOY.md](DEPLOY.md)).

## Working on it

- One branch per addition, named `type/short-description` (for example `feat/password-reset`).
- Commit messages are a single Conventional Commits line (`feat:`, `fix:`, `docs:`, and so on).
- Open a pull request and **squash merge** it into `main`.
- Never commit secrets. Use `.env.example` for templates.
- Update `CLAUDE.md` and `LOG.md` in the same change as the work they describe.
