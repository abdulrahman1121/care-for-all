# Data flow

How data moves through CareForAll. Labels: **built**, **built on branch** (tested, not merged), **planned** (see [README](README.md)). Dashed lines are planned.

## 1. System overview

Who talks to whom today, and who is planned.

```mermaid
flowchart LR
    subgraph Browser["Browser: React app (built)"]
        SPA["React single-page app<br/>hosted on Vercel (built)"]
    end

    subgraph Firebase["Google Firebase (built)"]
        Auth["Firebase Authentication<br/>email, password, Google"]
        FS[("Firestore<br/>users, organizations, members")]
        Rules{{"Security rules<br/>firestore.rules"}}
    end

    subgraph Backend["Java Spring Boot API (built on branch, runs locally only)"]
        Filter["Token filter<br/>verifies who is calling"]
        Org["GET /api/organization"]
    end

    SPA -- "sign in / sign up" --> Auth
    SPA -- "read and write directly (organizations, people)" --> Rules --> FS
    SPA -. "planned: calls with the sign-in token" .-> Filter
    Filter --> Org
    Filter -. "checks the token's signature with Google's public keys" .-> Auth
    Org -- "Admin SDK: reads, ignores the rules" --> FS

    SPA -. "planned: kiosk check-in, offline cache" .-> FS
    SPA -. "planned: voice audio or text" .-> Backend
```

**Why it is shaped this way.** The browser writes to Firestore directly because Firestore's offline cache then keeps working without a server (needed for the planned kiosk). The backend exists for work the browser can not do safely. Two different permission systems therefore exist: the **rules** guard the browser's access, and **Java code** guards the backend's access, because the Admin SDK bypasses the rules.

**Today the live site does not call the backend.** The backend runs only on the owner's machine until a hosting decision is made.

## 2. Registering an organization (built)

The first thing a new person does after signing up.

```mermaid
sequenceDiagram
    actor P as Person
    participant S as React app
    participant A as Firebase Auth
    participant F as Firestore (rules enforced)

    P->>S: Sign up (email and password, or Google)
    S->>A: create account
    A-->>S: signed in (token kept by the SDK)
    S->>F: read users/uid
    F-->>S: no orgId yet
    S-->>P: "Register your organization"
    P->>S: name and kind of care
    S->>F: ONE batch: create organization, owner membership, set users/uid.orgId
    Note over F: rules check all three writes together (existsAfter / getAfter)
    alt all three accepted
        F-->>S: ok
        S-->>P: /app with the modules for that kind of care
    else rules refuse, offline, or 15 s timeout
        F--xS: error or silence
        S-->>P: honest message, form kept filled in
    end
```

**What to notice.** The batch is all-or-nothing, so a half-registered person (an organization with no owner, or an owner pointing at nothing) can not exist. After a timeout the app says it could not confirm the save, because the write may still complete later.

## 3. Asking the backend for your organization (built on branch)

What `GET /api/organization` does, and every way it can end.

```mermaid
sequenceDiagram
    actor P as Person
    participant S as React app (planned caller)
    participant B as Backend token filter
    participant G as Google public keys
    participant C as OrganizationController
    participant F as Firestore (Admin SDK)

    P->>S: opens the app
    S->>B: GET /api/organization, Authorization: Bearer token
    B->>G: verify signature, expiry, project
    alt token not valid
        B-->>S: 401 {"error":"invalid_token"}
    else could not check right now
        B-->>S: 503 {"error":"unavailable"}
    else token valid, uid known
        B->>C: request with uid taken from the token
        C->>F: users/uid, get orgId
        alt no orgId
            C-->>S: 404 {"error":"no_organization"}
        else orgId unsafe, or no membership document, or organization malformed
            C-->>S: 403 {"error":"forbidden"}
        else database unreachable or slower than 5 s
            C-->>S: 503 {"error":"unavailable"}
        else member of the organization
            C-->>S: 200 id, name, type, modules, role
        end
    end
```

**Why these answers.**

- **401 vs 503.** 401 means "this token is bad", and the app should sign the person out. 503 means "we could not check", and the app should retry. Mixing them up would sign people out whenever Google's key server hiccups.
- **The uid comes only from the verified token.** A `?uid=` in the URL is ignored (tested).
- **The membership document is the permission.** `users/uid.orgId` is something the person wrote themselves, so it only says where to look. Access needs `organizations/{id}/members/{uid}` to exist.
- **The id is validated before use** (letters, digits, `_`, `-`, up to 128), so a stored value such as `../x` can not change which document is read.
- **Database trouble is never 403.** A person must not be told they have no access just because a read timed out.

**Known limit (do not assume otherwise).** The Firebase Auth emulator does not check token signatures, so the local tests prove the sorting of failures and the permission logic, but a forged signature can only be proven against real Firebase. The startup guard refuses to run in production with an emulator setting, so the unsigned-token shortcut can not be switched on by mistake.

## 3b. Turning a typed note into proposed entries (built on branch `feat/backend-log-interpreter`)

```mermaid
sequenceDiagram
    actor S as Staff (signed in)
    participant W as Browser (planned caller)
    participant B as Backend (token filter, LogController)
    participant F as Firestore (Admin SDK)

    S->>W: types (dictation arrives with feat/voice-logging) "Emma ate all her lunch and napped for 45 minutes"
    W->>B: POST /api/logs/parse {text}, Authorization: Bearer token
    B->>B: verify token, find the caller's organization (members document), check the text (1 to 2000 characters)
    B->>F: read people of THAT organization (names only, not archived)
    B->>B: RuleBasedLogInterpreter: split into clauses, match first names, find categories, tone and nap minutes
    B-->>W: 200 {entries: [{personId, personName, candidates, category, tone, minutes, detail, sourceText}], warnings}
    Note over B: nothing is stored and the text is never logged
    S->>W: reviews and edits each proposed entry, then confirms
    W->>F: (built on branch `feat/activity-logging`, see 4d) writes the confirmed entries under the security rules
```

**What it shows.** The backend only PROPOSES. It reads the people list of the caller's own organization, matches names, and returns structured entries; the browser shows them for the staff member to fix and confirm, and only then writes them to Firestore itself under the rules. So a wrong guess can never be saved by accident, and the backend never holds the text. The interpreter sits behind a `LogInterpreter` interface; today it is deterministic (keyword tables, whole-word name matching, simple negation), so an AI model can be dropped in later without changing the endpoint.

**Answers.** 401 bad token, 404 no organization, 403 not a member, 400 empty or too-long text or bad JSON, 503 if the people list cannot be read within 5 seconds (never 403 for "could not look"). The organization id always comes from the membership lookup, never from the request.

**Honest limits.** English only; no fuzzy name matching (a misspelt name matches nobody and comes back with `personId: null` for the person to choose); two children with the same first name come back as `candidates`; the keyword tables are my judgment, tested only on made-up sentences.

## 3c. Pattern observations (built on branch `feat/backend-insights`)

```mermaid
sequenceDiagram
    actor S as Staff or owner (signed in)
    participant W as Browser (planned caller)
    participant B as Backend (InsightsController, PatternDetector)
    participant F as Firestore (Admin SDK)

    S->>W: opens Patterns
    W->>B: GET /api/insights?tz=America/Los_Angeles, Authorization: Bearer token
    B->>B: verify token, find the caller's organization, check tz
    B->>F: read people (500 max), logs of the last 42 days (5000 max), check-ins of the last 42 days (5000 max)
    B->>B: PatternDetector.detect(now, tz, people, logs, checkins) - pure function, no database, no clock
    B-->>W: 200 {observations, coverage, truncated, skippedDocuments, disclaimer}
    Note over W: shown as calm observations with the numbers, never as a diagnosis
```

**The three rules (every number is a named value in `PatternConfig`, and each rule stays silent without enough history).** "Recent" is the last 7 calendar days including today in the caller's time zone, "baseline" the 28 days before that.

1. **More concerning notes than usual:** at least 3 notes with tone `concern` in the recent week AND at least twice the weekly average of the baseline (baseline never below 0.5 a week, so a quiet history still needs a real jump); needs notes on at least 5 different baseline days.
2. **Shorter naps:** the average of the last 5 naps with minutes against the 10 before them; flagged if down by at least 30% and at least 15 minutes; needs at least 15 such naps.
3. **Fewer days attended:** distinct days with a check-in in the recent week against the weekly average of the baseline; flagged if at least 2 days lower and the baseline is at least 3 days a week; needs check-ins on at least 8 baseline days. Days use the tap's own clock reading (`clientAt`), the same as the screens.

**Wording rule.** Text is plain and factual with the numbers ("4 concerning notes in the last 7 days, compared with about 1 a week over the 4 weeks before. This is an observation, not a conclusion."), the response carries a fixed disclaimer, and no wording names an illness or disorder.

**Failure handling.** Junk documents are skipped and counted (`skippedDocuments`); reading caps set `truncated` instead of failing; a database read that fails or takes over 5 seconds answers 503 (never 403 or 500); a bad time zone answers 400; duplicate and future-dated events are ignored; archived people never appear; day grouping follows the caller's time zone, including daylight-saving changes (tested).

## 4. Adding and changing a person (built; the roster part is built on branch `feat/roster-and-anonymous-guard`)

The People module. The browser writes straight to Firestore, so the security rules are the only lock here; the Java backend is not involved. Since the roster work, every save writes TWO documents in one batch: the person and a minimal roster entry for shared tablets.

```mermaid
sequenceDiagram
    actor O as Owner
    participant S as React app
    participant F as Firestore (rules enforced)

    O->>S: opens "Add a child"
    Note over S: the person's id is made now and reused on every retry
    O->>S: fills in the person and the contact, presses Save
    S->>S: check names, date, phone, email in the browser
    alt something is wrong
        S-->>O: message under each field, nothing is sent
    else all fields valid
        S->>F: ONE batch: set people/id (server times, archived false) AND set roster/id (first name, initial, archived)
        Note over F: rules: caller is a real account and the owner, exact field list, names, real past date, phone and email patterns, AND the roster entry matches the person and carries this write's server time
        alt accepted
            F-->>S: ok, the live list updates
            S-->>O: back to the list
        else refused (not the owner, invalid data, or roster does not match)
            F--xS: permission-denied, neither document is written
            S-->>O: message, form kept as typed
        else offline or no answer for 15 s
            S-->>O: "we couldn't confirm it was saved", form kept
            Note over S,F: the write may still commit later, so the list shows the person as Saving and a retry with the same id can not create a second person
        end
    end
```

**What to notice.**

- **Two layers check the same patterns.** The browser's checks help the person; the rules are the real lock, because anyone can send their own requests. A drift test compares the browser's phone and email patterns with the ones in `firestore.rules`.
- **One update rule covers editing, archiving and restoring.** The whole record must still be valid after the change and `createdAt` can not change. Nothing can be deleted yet (delete comes after check-in exists).
- **A removed email is deleted from the record**, not left as an empty value.
- **The roster is a minimal copy for shared tablets** (built on branch): `organizations/{orgId}/roster/{personId}` holds only the first name, the first character of the last name, `archived` and `updatedAt`. It never holds a birth date or contact details, so a tablet that can read the roster (next branch) cannot read those.
- **The roster cannot drift (built on branch).** A roster write is only accepted if it matches the person as it will be after the same batch (`getAfter`), and a person write is only accepted if a roster entry stamped with the same server time is in the batch. So a saved person always has a matching roster entry, or the whole save is refused (tested: a refused person leaves no roster entry behind).
- **Existing people saved before the roster have no entry** until they are edited, archived or restored once (each of those writes the entry).
- **Anonymous sign-ins are refused by the rules (built on branch).** `signedIn()` now rejects the Firebase `anonymous` provider, so when anonymous sign-in is switched on for shared tablets (a later branch), a stranger with the public web config still cannot create profiles or organizations.

## 4b. Pairing a shared tablet (built on branch `feat/kiosk-pairing`)

```mermaid
sequenceDiagram
    participant T as Tablet (/kiosk, its own anonymous identity)
    participant FS as Firestore (rules)
    participant O as Owner (signed in, Check-in module)

    T->>FS: sign in anonymously (named Firebase app "kiosk")
    T->>FS: create pairingCodes/{code} = {kioskUid, createdAt = server time}
    FS-->>T: refused if the code already exists (tablet picks another)
    Note over T: shows the code, e.g. DQTK-B2VX, and watches kiosks/{its uid}
    O->>FS: get pairingCodes/{typed code}
    O->>FS: ONE batch: create kiosks/{kioskUid} {orgId, name, code, createdBy}, delete pairingCodes/{code}
    FS-->>O: refused unless the owner owns orgId, the code is less than 15 minutes old and belongs to that uid
    FS-->>T: kiosks/{its uid} appears, so the tablet is paired
    T->>FS: read organizations/{orgId}/roster (allowed only while its kiosk document exists)
    O->>FS: later: delete kiosks/{kioskUid} (revoke)
    FS-->>T: the document disappears, roster reads are refused, the screen shows a new code
```

**What it shows.** A tablet has no account, so it proves nothing about itself except a random anonymous uid. The 8-character code is a short-lived bearer secret shown only on the tablet's own screen: whoever types it in an owner's app pairs that tablet to that owner's organization. Everything is enforced by the security rules (no backend involved): the code is made only by an anonymous identity for itself, can be created but never overwritten, expires 15 minutes after the server stamped it, and pairing needs one batch that creates the kiosk document and removes the code. The kiosk document id is the tablet's uid, so a tablet belongs to one organization; revoking is deleting that document, and every rule that lets a tablet read something checks that the document still exists.

**Failure handling (built).** A taken code is skipped and a fresh one is tried; a code that is not found, expired or already used gives the owner a specific message and the form keeps what was typed; a pairing that cannot be confirmed in 15 seconds says so; a revoked tablet drops back to a new code with an explanation; damaged roster or kiosk records are skipped and counted.

## 4c. Checking someone in, online and offline (built on branch `feat/check-in`)

```mermaid
sequenceDiagram
    participant T as Tablet (/kiosk, persistent cache)
    participant C as Tablet's local storage (IndexedDB)
    participant FS as Firestore (rules)
    participant O as Owner's screen (Today)

    T->>FS: listen to roster and to checkins where clientAt >= start of today
    T->>T: tap a name, then Check in (two taps, so a slip does not record anything)
    T->>C: save event {id made on the tablet, personId, kind, at = server time (pending), clientAt = tablet clock}
    T-->>T: list shows "Here since 8:02 - waiting to be sent" (pending write)
    alt online
        C->>FS: send the event
        FS-->>FS: rules: paired tablet, plain id, kind in/out, kioskId = this tablet, at = server time, clientAt within -14 days..+5 min, person on the ACTIVE roster
        FS-->>T: confirmed (the "waiting" label disappears)
        FS-->>O: the event appears live
    else offline
        Note over C: the event stays on the tablet, survives a reload, nothing fails
        C->>FS: when the connection returns, send it (exactly once)
        FS-->>FS: at = the time it ARRIVED (later than clientAt)
        alt tablet was removed meanwhile
            FS-->>T: permission-denied: the tablet shows "could not be saved, tell the owner"
        end
    end
    O->>FS: owner can add a check-in or out by hand (recorded as the owner)
```

**What it shows.** A check-in is an append-only event, never an edit: "in", "out", the person, who recorded it, a server time (`at`, the audit trail) and the device's own clock reading (`clientAt`). The id is made on the device before the first attempt, so a retry is the same document and the rules refuse the second write instead of recording twice. Who is in right now is derived: the last event of each person decides, ordered by `clientAt`, then `at`, then id. The day a tap belongs to, and the order, use `clientAt` because a tap made offline has no server time until it syncs (a query on the server time would even hide the tablet's own pending tap from the tablet, seen in a real browser test).

**Failure handling (built).** Offline taps are saved on the tablet and survive a reload (the page was reloaded with the connection cut and rebuilt from local storage); the screen shows how many are "waiting to be sent"; a tap that the server later refuses (for example the tablet was removed) is reported on the tablet; damaged events are skipped and counted; the owner's manual buttons keep the event id across a retry and say "already recorded" if the first attempt had gone through; the screen follows midnight by itself.

## 4d. Writing the daily log (built on branch `feat/activity-logging`)

```mermaid
sequenceDiagram
    actor S as Staff (signed in)
    participant W as Browser (Daily log module)
    participant B as Backend (POST /api/logs/parse)
    participant R as Firestore security rules
    participant F as Firestore

    S->>W: types a note and presses Interpret
    W->>B: POST /api/logs/parse (10 s timeout, one retry with a fresh token on 401)
    alt backend not configured, unreachable, slow or refusing
        B-->>W: error (or no answer)
        W-->>S: plain message, the note stays in the box, "Add an entry by hand" still works
    else proposals arrive
        B-->>W: proposed entries
        W->>W: parseInterpretation drops anything that is not the expected shape and counts it
        W-->>S: one editable card per entry (person, kind, how it went, minutes, text)
    end
    S->>W: fixes the cards and presses Save
    W->>W: draftProblem: a person on the roster, text 1 to 300 characters, nap minutes 0 to 600
    W->>R: batched writes of organizations/org/logs/id, at most 15 different people per batch
    R->>R: member, exact fields, category and tone from the lists, author is the writer, createdAt is server time, loggedAt within 30 days and not in the future, person on the active roster
    alt accepted
        R->>F: store (immutable)
        F-->>W: live list of recent entries updates (marked saving until confirmed)
    else refused or timed out
        R-->>W: error for that batch only
        W-->>S: the unsaved cards stay, each with its own message, the others are saved
    end
```

**Why it is shaped this way.**

- **Two systems, one path out.** The backend suggests, the staff member confirms, the browser saves under the rules. The backend never writes, so there is no second permission system for writes, and offline saving works through Firestore's own queue.
- **The backend is optional.** Typing an entry by hand needs no backend, so a hosting outage never stops record-keeping; only the suggestion step is lost.
- **Retries never duplicate.** The log id is made when a card appears and reused by every retry; a card whose save timed out is first looked up by its id, so it is counted as saved instead of looking like a permission error.
- **A measured limit shaped the batching.** The rules look each person up once per batch, and the rules engine allows 20 lookups per batch (19 different people worked, 20 was refused, measured on the emulator), so saves are split into groups of at most 15 people. Each group is all-or-nothing; a failed group leaves only its own cards on screen.
- **Why `loggedAt` is chosen by the device but bounded.** Staff may log a few minutes late, so the time is the device's; the rules keep it within 30 days back and 5 minutes ahead of the server time.

**Honest limits.** Entries cannot be edited (add another to correct, the owner can delete one); free text can hold anything the staff type (the page tells them not to write diagnoses; the rules cannot police wording); the note text is sent to our own backend only, never stored there.

## 4e. Dictating a note (built on branch `feat/voice-logging`)

```mermaid
sequenceDiagram
    actor S as Staff
    participant W as Browser (Daily log)
    participant V as Browser speech service (Google or Apple, outside CareForAll)

    S->>W: presses Dictate
    alt first use in this browser session
        W-->>S: explains that the voice goes to the browser maker's servers and asks
        S->>W: "I understand" (or Cancel and type)
    end
    W->>V: SpeechRecognition.start (English, continuous, interim results)
    V-->>W: audio is processed there, text comes back (interim, then final phrases)
    W->>W: final phrases are appended to the note box (limit 2000), interim text is only shown
    alt microphone blocked, none found, offline, nothing heard
        V-->>W: error code
        W-->>S: a plain message and the note so far is kept
    end
    S->>W: Stop, or Interpret, or leaves the page (all stop listening)
    Note over W: from here the note follows the same path as a typed note (4d): Interpret, review, Save, with source "voice"
```

**What it shows.** Dictation only fills the same note box that typing fills. Nothing about the voice reaches CareForAll's backend or database: only the resulting text, after the staff member reviews it, is ever saved, and each saved entry is marked `source: voice`. **The one honest caveat is the second participant:** the speech service belongs to the browser maker, so the screen explains this and asks before the first use in each session (remembered in `sessionStorage`, gone when the tab closes).

**Failure handling.** `lib/dictation.ts` reports start failures and every error through one callback (never thrown), ends a session exactly once even when the browser sends its error and end events in either order, releases the screen if the browser never sends "end" after Stop, keeps the last phrase spoken as Stop was pressed, and ignores anything after the session ended. Browsers without the API (Firefox) simply do not show the button.

## 4f. Opening the Patterns screen (built on branch `feat/pattern-insights`)

```mermaid
sequenceDiagram
    actor O as Owner or staff
    participant W as Browser (Patterns module)
    participant B as Backend (GET /api/insights, section 3c)

    O->>W: opens Patterns
    W->>B: GET /api/insights?tz=browser time zone (10 s timeout, one retry on 401)
    alt answer in the expected shape
        B-->>W: observations, coverage, disclaimer
        W->>W: parseInsights drops unknown kinds and damaged items and counts them
        W-->>O: calm observations per person, the disclaimer, how many people had enough history
    else not configured, unreachable, slow, refused or malformed
        B-->>W: error or nothing
        W-->>O: a plain message with Check again (the last good list stays on screen, marked possibly out of date)
    end
    O->>W: Check again
    Note over W: a counter makes sure an older answer can never replace a newer one
```

**Why it is shaped this way.** The screen only displays what the backend worked out; it never writes, never builds its own wording about what a change means, and keeps the disclaimer on screen in every state. The words of each observation come from fixed backend templates (numbers plus "an observation, not a conclusion").

**Honest limits.** Needs the hosted backend and `VITE_API_URL`; shows nothing until a person has about five weeks of history; no dismiss, no notifications.

## 5. Data model

```mermaid
erDiagram
    USER ||--o| ORGANIZATION : "orgId (set once)"
    ORGANIZATION ||--|{ MEMBER : has
    USER ||--o{ MEMBER : "is"
    ORGANIZATION ||--o{ PERSON : "has (built)"
    PERSON ||--o| ROSTER_ENTRY : "mirrored in the same batch (built on branch)"
    PERSON ||--o{ CHECKIN : "events (built on branch)"
    PERSON ||--o{ LOG_ENTRY : "daily log (built on branch)"
    ORGANIZATION ||--o{ KIOSK : "paired tablets (built on branch)"
    KIOSK ||--o| PAIRING_CODE : "consumed when paired"

    USER {
        string uid "users/uid (built)"
        string orgId "built, set once, only to an org you own"
        string orgName "legacy, optional"
    }
    ORGANIZATION {
        string id "organizations/orgId (built)"
        string name "1 to 80 characters"
        string type "childcare, senior-care, disability-support"
        list modules "module ids"
        string ownerUid
        timestamp createdAt
    }
    MEMBER {
        string uid "organizations/orgId/members/uid (built)"
        string role "owner is the only role so far"
        timestamp createdAt
    }
    PERSON {
        string id "organizations/orgId/people/id (built)"
        string firstName "1 to 50 characters"
        string lastName
        string dateOfBirth "text YYYY-MM-DD, a real date, not in the future"
        string contactFirstName "guardian or emergency contact"
        string contactLastName
        string contactPhone "stored as +12069871243"
        string contactEmail "optional, left out when empty"
        bool archived "archive hides, nothing is deleted"
        timestamp createdAt
        timestamp updatedAt
    }
    ROSTER_ENTRY {
        string id "organizations/orgId/roster/personId, same id as the person (built on branch)"
        string firstName "equals the person's first name"
        string lastInitial "first character of the last name"
        bool archived "equals the person's archived flag"
        timestamp updatedAt "server time of the batch that wrote it"
    }
    KIOSK {
        string id "kiosks/tabletUid (top level, the tablet's anonymous uid) (built on branch)"
        string orgId "the organization it belongs to"
        string name "1 to 40 characters"
        string code "the pairing code that was used"
        timestamp createdAt "server time"
        string createdBy "the owner who approved it"
    }
    PAIRING_CODE {
        string id "pairingCodes/code, 8 characters, no 0 O 1 I (built on branch)"
        string kioskUid "the tablet that made it"
        timestamp createdAt "server time; valid for 15 minutes"
    }
    CHECKIN {
        string id "organizations/orgId/checkins/eventId, made on the device (built on branch)"
        string personId "must be on the active roster"
        string kind "in or out"
        string kioskId "uid of the tablet or owner that wrote it"
        timestamp at "server time (the time it arrived)"
        timestamp clientAt "the device clock at the tap; between -14 days and +5 minutes of the server time"
    }
    LOG_ENTRY {
        string id "organizations/orgId/logs/logId, made in the browser (built on branch)"
        string personId "must be on the active roster"
        string category "meal, nap, mood, activity, health, incident or note"
        string tone "positive, neutral or concern"
        int minutes "optional, nap only, 0 to 600"
        string detail "1 to 300 characters"
        string source "typed, voice or manual"
        timestamp loggedAt "device time; within 30 days back and 5 minutes ahead"
        timestamp createdAt "server time"
        string authorUid "who saved it"
    }
```

**Who can read or write what (built).**

| Data | Browser (security rules) | Backend (Admin SDK) |
| --- | --- | --- |
| `users/{uid}` | only that person; `orgId` can be set once | reads it, never writes |
| `organizations/{id}` | members read one by id, nobody lists; create once; no updates or deletes | reads it after checking membership in Java |
| `organizations/{id}/members/{uid}` | created together with the organization; no updates or deletes | reads it to decide access |
| `organizations/{id}/people/{personId}` (built) | any member reads; only the owner creates or updates; nobody deletes | not used yet |
| `organizations/{id}/roster/{personId}` (built on branch) | any member reads; only the owner writes, only together with the matching person; nobody deletes | not used yet |
| `organizations/{id}/roster/{personId}` also by a paired tablet (built on branch) | a tablet whose `kiosks/{uid}` document names this organization may read, never write | not used yet |
| `organizations/{id}/checkins/{eventId}` (built on branch) | members and paired tablets read; only a paired tablet or the owner creates (never updates or deletes), with the checks in 4c | reads it for patterns (planned) |
| `organizations/{id}/logs/{logId}` (built on branch) | any member reads and creates (checks in 4d); nobody updates; only the owner deletes | reads it for patterns (insights endpoint) |
| `pairingCodes/{code}` (built on branch) | an anonymous identity creates its own, never overwrites; any real signed-in person reads by exact id; never listed; deleted only in the pairing batch | not used |
| `kiosks/{tabletUid}` (built on branch) | the tablet reads its own; the organization's owner creates (with a valid code), lists and deletes; no updates | not used |
| everything else | denied | n/a |

Anonymous Firebase identities are refused by every rule except the tablet rules above (the guard from the previous branch stays).

The module ids and care types exist in two places, `frontend/src/data/modules.ts` and `firestore.rules`, and now also in the backend's `FirestoreOrganizationLookup`. Keep all three in sync.

## 7. Where things run (deployment view)

```mermaid
flowchart LR
    subgraph Browser
      APP[React app]
      TAB[Shared tablet page /kiosk]
    end
    subgraph Vercel
      STATIC[Static site, built from main - built]
    end
    subgraph Firebase
      AUTH[Authentication - built]
      FS[(Firestore plus security rules - built)]
    end
    subgraph Host to be chosen
      API[Java API in a container, Dockerfile built, NOT hosted]
    end
    SPEECH[Browser maker speech service - outside CareForAll]

    STATIC --> APP
    APP -->|sign-in, reads and writes under the rules| FS
    APP --> AUTH
    TAB -->|anonymous sign-in, roster, check-ins| FS
    APP -->|ID token, only for Interpret and Patterns - planned until hosted| API
    API -->|Admin SDK, read only, bypasses the rules| FS
    API -->|verifies ID tokens| AUTH
    APP -.->|Dictate: audio goes here, text comes back| SPEECH
```

**What it shows.** The website and the tablet page talk to Firebase directly, and the security rules are the lock. The Java API is the only part that is not live: it reads Firestore with the Admin SDK (which ignores the rules, so its own membership check is the lock) and only the two backend features depend on it. The speech service is drawn because the voice really does leave the device there. Nothing in this diagram is a "planned" box except the browser-to-API arrow, which exists in the code but has no host to point at yet. Details and the go-live order are in `DEPLOY.md`.

## 6. Planned flows (not built, not drawn as if they were)

- **Notifications about observations (email or push):** not built; the owner sees observations only when opening Patterns.
- **A service worker so the tablet's PAGE loads offline (planned, not in the MVP):** Firestore's offline cache keeps the data and the taps, but a reload while offline needs the app itself cached. Not built because it affects the whole site.

- **Deleting a person for good:** deliberately left until check-in exists, because deleting must decide what happens to that person's check-ins.
- **Staff accounts or a limited kiosk session:** only the owner role exists, so staff can not use the app yet.
- **Audio upload and server-side speech to text:** not built; dictation uses the browser's speech service (see 4e). A server-side option would keep voice off third-party services but needs hosting, storage and consent design.
- **Hosting the backend and its service-account key**: undecided (AWS is the plan).
