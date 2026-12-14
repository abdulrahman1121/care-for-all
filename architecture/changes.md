# Architecture changes

Newest first. Each entry says what changed, why, and links to the matching row of the Decisions Log in [`../CLAUDE.md`](../CLAUDE.md).

## 2026-12-14: Shipping readiness (branch `feat/ship-readiness`)

- **What:** a `Dockerfile` for the backend (two stages, non-root, `CAREFORALL_ENV=prod` by default), `PORT` honoured, `DEPLOY.md`, a deployment diagram (section 7 of `data-flow.md`) and a README rewrite that separates what is merged from what is still on branches.
- **Why:** step 8 of the MVP chain: everything needed to host the backend and switch the features on, written down in order, with the parts that need the owner's accounts clearly marked as theirs.
- **Data flow:** no data flow changed; section 7 shows where each part runs.
- **Consequences to remember:** the image was built and run locally (see `CLAUDE.md`) but never on a real host or with a real service-account key; hosting is still the owner's decision.
- Decisions Log: "2026-12-14" rows.

## 2026-12-14: Patterns screen (branch `feat/pattern-insights`)

- **What:** new `insights` module ("Patterns", shown to every organization through `coreModules`) that calls `GET /api/insights?tz=<browser zone>` and shows the observations per person, with the disclaimer always visible. `lib/insights.ts` checks the answer before it is shown. No new rules except the module id allowlist; no new stored data.
- **Why:** step 7 of the MVP chain: "pattern-change alerts (observations, never diagnoses)".
- **Data flow:** section 3c of `data-flow.md` (the backend side) plus section 4f (the screen side). Nothing is written.
- **Consequences to remember:** module ids now exist in four places and a test (`11-insights-logic.test.ts`, I12) compares the browser registry with the rules; the screen shows nothing for about five weeks of history; there are no notifications yet (the owner has to open the screen).
- Decisions Log: "2026-12-14" rows.

## 2026-12-14: Voice logging by browser dictation (branch `feat/voice-logging`)

- **What:** a Dictate button in the Daily log that fills the note box through the browser's SpeechRecognition (`lib/dictation.ts`), with an explicit consent step before the first use in a browser session. Entries made from dictated notes are saved with `source: voice`.
- **Why:** step 6 of the MVP chain: "logging by voice". It reuses the interpreter, review and save path, so there is no new backend or database change.
- **Data flow:** section 4e. **New party in the data flow:** the browser maker's speech service receives the audio (outside our control), which is why the consent text and the privacy page say so.
- **Consequences to remember:** no audio is uploaded or stored by us; Firefox has no button; English only (the interpreter is English only); a server-side alternative is not built.
- Decisions Log: "2026-12-14" rows.

## 2026-12-14: Daily log (branch `feat/activity-logging`)

- **What:** new `logs` module (shown to every organization through `coreModules`), `organizations/{org}/logs/{logId}` with rules (members create; immutable; owner deletes), a backend client in the browser (`lib/api.ts`, `VITE_API_URL`), and the Daily log screen: type a note, Interpret (backend), edit the suggested entries, Save (browser to Firestore, batched).
- **Why:** step 5 of the MVP chain: "logging by typing".
- **Data flow:** section 4d and the data model in `data-flow.md`. The backend still only reads and suggests; the browser writes.
- **Consequences to remember:** a batch may touch at most 19 different people (rules engine lookup limit, measured), so saves are split at 15; the live site cannot use "Interpret" until the backend is hosted and `VITE_API_URL` is set (manual entries work without it); module ids exist in three places and now include `logs`.
- Decisions Log: "2026-12-14" rows.

## 2026-12-14: Backend pattern insights (branch `feat/backend-insights`)

- **What:** `GET /api/insights?tz=...` returns calm, numeric observations per person from the last 42 days of logs and check-ins: more concerning notes than usual, shorter naps, fewer days attended. `PatternDetector` is a pure function (no Firestore, no clock) with every threshold in `PatternConfig`. `OrgDataReader` gained `readLogs` and `readCheckIns` (capped, junk-skipping).
- **Why:** step 4 of the MVP chain: "pattern-change alerts (observations, never diagnoses)" from the product plan.
- **Data flow:** section 3c of `data-flow.md`. The backend only reads; check-ins are read by the tap's own clock reading (`clientAt`) to match the screens.
- **Consequences to remember:** the thresholds are first guesses and need real data to tune; a person needs about 5 weeks of history before any rule can speak; text never labels a condition.
- Decisions Log: "2026-12-14" rows.

## 2026-12-14: Backend log interpreter (branch `feat/backend-log-interpreter`)

- **What:** `POST /api/logs/parse` turns a free-text note into proposed structured entries (person, category, tone, nap minutes). New backend pieces: `OrgDataReader` (reads people with caps, timeouts and junk-skipping, behind an interface), `MemberResolver` (the shared "which organization is the caller in" step), `ApiExceptionHandler`, and the `LogInterpreter` interface with a deterministic `RuleBasedLogInterpreter`.
- **Why:** step 3 of the MVP chain. Logging by typing and by voice both end in the same box, so one backend endpoint serves both, and it keeps the matching logic out of the browser so an AI interpreter can replace it later.
- **Data flow:** section 3b of `data-flow.md`. The backend only reads (`people`); the browser saves the confirmed entries itself (next branches).
- **Consequences to remember:** the Admin SDK ignores Firestore rules, so `MemberResolver` (a Java check) is the only lock on which organization's people are read; names from the roster are sent to our own backend and nowhere else; English only.
- Decisions Log: "2026-12-14" rows.

## 2026-12-14: Check-in events and the offline tablet (branch `feat/check-in`)

- **What:** `organizations/{orgId}/checkins/{eventId}` (immutable events), the tablet's tap-to-check-in screen with Firestore's persistent offline cache (only in the kiosk's own Firebase app), the owner's "Today" view with manual check-in/out, and the rules that allow only a paired tablet or the owner to add events.
- **Why:** step 3 of the check-in plan and the data attendance patterns will be computed from.
- **Data flow:** section 4c of `data-flow.md`. No backend involved yet; the backend will read these events for pattern insights.
- **Decision worth remembering:** days and ordering use the tablet's clock reading (`clientAt`), not the server time, because a tap made offline has no server time until it syncs (found in a real browser test: a query on the server time hid the tablet's own pending tap). The server time stays on every event as the audit trail. The rules bound `clientAt` to between 14 days behind and 5 minutes ahead of the server.
- **Consequences to remember:** a tablet with a clock set far behind will put taps on the wrong day; events cannot be edited (a mistake is fixed by adding another event); the rules must be republished.
- Decisions Log: "2026-12-14" rows.

## 2026-12-14: Pairing shared tablets (branch `feat/kiosk-pairing`)

- **What:** two new top-level collections, `pairingCodes/{code}` and `kiosks/{tabletUid}`, and a new route `/kiosk` that runs on its own Firebase app (named "kiosk") with an anonymous identity. A paired tablet may read the organization's roster and nothing else. The owner pairs, lists and removes tablets in the new Check-in module. A new `rules-tests/` folder holds the automated rules tests (this repays the "tests live only in the scratch folder" debt).
- **Why:** step 2 of four toward shared-tablet check-in. A tablet is not a person, so it gets its own limited identity instead of an owner's login being left on it.
- **Data flow:** see section 4b of `data-flow.md`. No backend involved: the pairing is enforced entirely by security rules. The new module id `checkin` is shown to every organization (`coreModules`) because organizations cannot be edited after creation.
- **Consequences to remember:** anonymous sign-in must be switched on in the Firebase console (Authentication, Sign-in method, Anonymous) before pairing works on the real project; anyone with the public web config can create anonymous identities and pairing-code documents (the rules cannot rate-limit, so this is storage spam only; App Check is the later fix); a revoked tablet keeps its anonymous identity but loses every read; the rules must be republished.
- Decisions Log: "2026-12-14" rows.

## 2026-12-13: Roster entries and the anonymous guard (merged, PR #17)

- **What:** (1) `organizations/{orgId}/roster/{personId}`: a minimal copy of each person (first name, first character of the last name, archived, updatedAt) written in the SAME batch as the person, and required by the rules for every person create and update. (2) `signedIn()` in `firestore.rules` now refuses Firebase's `anonymous` provider.
- **Why:** step 1 of four toward the shared-tablet check-in. A tablet must be able to list who is enrolled without being able to read birth dates and contact details (rules cannot hide fields inside one document, so the tablet gets its own small collection). Anonymous sign-in is how a tablet will get an identity later, and without the guard anyone with the public web config could make an anonymous identity and create junk profiles and organizations.
- **Data flow:** every person save is now one two-document batch (before: one document). The rules compare the roster entry with the person after the write (`getAfter`) and require the roster's `updatedAt` to be this write's server time, so a roster entry can neither drift nor be a stale leftover. A save the rules refuse writes neither document.
- **Consequences to remember:** the roster initial uses the first character as JavaScript sees it, and the rules engine counts UTF-16 units, so `isInitialOf()` accepts one unit or exactly one two-unit character (proved in the emulator, not on the real service). People saved before this change have no roster entry until they are edited, archived or restored once. Deploy order: publish the rules and merge the frontend close together, because the new rules refuse the old frontend's person writes and the new frontend's writes need the new rules.
- Decisions Log: "2026-12-13" rows.

## 2026-12-12: Phone number input (merged, PR #16)

- **What:** the phone box now has a country picker (default US/Canada, the full list) and a number box that is left alone while typing and tidied when you leave it. Too many digits is an error, never silently cut. A pasted `+44 ...` picks the country.
- **Why:** two problems found while testing People: the cursor jumped when editing the middle of a number, and a US number without its leading 1 was saved as a foreign number (the digits alone can not tell them apart).
- **Data flow:** unchanged. The browser still sends one string, `+<code><digits>`, and `firestore.rules` is not touched. Only the form's two fields (`contactCountry`, `contactPhone`) are new, and they never leave the browser.
- **Consequence to remember:** the list of calling codes now lives in `frontend/src/lib/countries.ts`; a saved number is split back into country and number by matching the code, so the codes must stay prefix-free (a test checks it).
- Decisions Log: "2026-12-12" row.

## 2026-12-09: People module, child profiles (merged, PR #15)

- **What:** `organizations/{orgId}/people/{personId}` documents (name, date of birth, and one contact with name, phone and optional email) with add, edit, archive and restore in the People module. Rules: any member reads, only the owner writes, nobody deletes; one update rule covers edit, archive and restore.
- **Why:** check-in and voice logging both need people to exist first. The collection is called `people` (not `children`) so the same module and data work for every kind of care; the screen wording changes with the care type.
- **Decisions:** stored under the organization; contact is a name plus a required phone and optional email; phone is stored normalized (`+12069871243`) and shown with dashes; editing is included; archive now, permanent delete after check-in. The Java backend is not involved, the rules are the only lock.
- **Consequence to remember:** the module ids, care types and these field limits now live in `modules.ts`, `firestore.rules` and the backend lookup (organization data only); the phone and email patterns live in `contact.ts` and `firestore.rules`.
- Decisions Log: "2026-12-09" rows.

## 2026-12-07: Java backend skeleton (merged, PR #13)

- **What:** a Spring Boot service in `backend/` that verifies a Firebase sign-in token on every request and answers three endpoints: `GET /api/health` (public), `GET /api/me`, `GET /api/organization`. It reads Firestore with the Firebase Admin SDK.
- **Why:** the browser can not safely do some future work (voice processing, summaries, anything with a secret key), so a server we control is needed. The skeleton proves the hard first part: knowing who is calling and checking what they may see.
- **Decisions:** Firestore stays the database and the browser keeps writing directly under security rules (keeps Firestore's offline cache for the planned kiosk); the backend only handles what rules can not. Maven, Firebase Admin SDK for token checks, local-only hosting for now.
- **Consequence to remember:** the Admin SDK ignores Firestore security rules, so the permission checks in Java are the only permission layer for anything the backend reads. The live Vercel site does not call the backend yet, and can not until the backend is hosted.
- Decisions Log: "2026-12-07 Backend direction" rows.

## 2026-12-06: Organizations and modules (merged, PR #11) and app layout (PR #12)

- **What:** `organizations/{orgId}`, `organizations/{orgId}/members/{uid}` and `users/{uid}.orgId`, written in one batch; the signed-in app at `/app` built from the organization's enabled modules; a second route group with a minimal header and footer.
- **Why:** one URL for every care type, with the care type deciding the default modules.
- Decisions Log: "2026-12-06" rows.
