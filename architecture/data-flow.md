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

## 4. Adding and changing a person (built on branch)

The People module, on `feat/child-profiles`. The browser writes straight to Firestore, so the security rules are the only lock here; the Java backend is not involved.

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
        S->>F: set organizations/org/people/id (server times, archived false)
        Note over F: rules: caller is the owner, exact field list, names, real past date, phone and email patterns
        alt accepted
            F-->>S: ok, the live list updates
            S-->>O: back to the list
        else refused (not the owner, or invalid data)
            F--xS: permission-denied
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

## 5. Data model

```mermaid
erDiagram
    USER ||--o| ORGANIZATION : "orgId (set once)"
    ORGANIZATION ||--|{ MEMBER : has
    USER ||--o{ MEMBER : "is"
    ORGANIZATION ||--o{ PERSON : "has (built on branch)"
    PERSON ||--o{ CHECKIN : "planned"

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
        string id "organizations/orgId/people/id (built on branch)"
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
    CHECKIN {
        string id "planned: check-in events"
    }
```

**Who can read or write what (built).**

| Data | Browser (security rules) | Backend (Admin SDK) |
| --- | --- | --- |
| `users/{uid}` | only that person; `orgId` can be set once | reads it, never writes |
| `organizations/{id}` | members read one by id, nobody lists; create once; no updates or deletes | reads it after checking membership in Java |
| `organizations/{id}/members/{uid}` | created together with the organization; no updates or deletes | reads it to decide access |
| `organizations/{id}/people/{personId}` (built on branch) | any member reads; only the owner creates or updates; nobody deletes | not used yet |
| everything else | denied | n/a |

The module ids and care types exist in two places, `frontend/src/data/modules.ts` and `firestore.rules`, and now also in the backend's `FirestoreOrganizationLookup`. Keep all three in sync.

## 6. Planned flows (not built, not drawn as if they were)

- **Deleting a person for good:** deliberately left until check-in exists, because deleting must decide what happens to that person's check-ins.
- **Staff accounts or a limited kiosk session:** only the owner role exists, so staff can not use the app yet.
- **Check-in** (staff tap a child's name on a shared tablet): Firestore offline cache, an idempotent event id made on the device so a retry never records twice, and rules for who may write.
- **Voice logging**: speech to text, turning the sentence into structured entries, a staff confirmation step before anything is saved, consent and retention rules.
- **Hosting the backend and its service-account key**: undecided (AWS is the plan).
