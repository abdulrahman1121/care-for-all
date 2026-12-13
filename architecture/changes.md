# Architecture changes

Newest first. Each entry says what changed, why, and links to the matching row of the Decisions Log in [`../CLAUDE.md`](../CLAUDE.md).

## 2026-12-12: Phone number input (branch `fix/phone-input`, not merged yet)

- **What:** the phone box now has a country picker (default US/Canada, the full list) and a number box that is left alone while typing and tidied when you leave it. Too many digits is an error, never silently cut. A pasted `+44 ...` picks the country.
- **Why:** two problems found while testing People: the cursor jumped when editing the middle of a number, and a US number without its leading 1 was saved as a foreign number (the digits alone can not tell them apart).
- **Data flow:** unchanged. The browser still sends one string, `+<code><digits>`, and `firestore.rules` is not touched. Only the form's two fields (`contactCountry`, `contactPhone`) are new, and they never leave the browser.
- **Consequence to remember:** the list of calling codes now lives in `frontend/src/lib/countries.ts`; a saved number is split back into country and number by matching the code, so the codes must stay prefix-free (a test checks it).
- Decisions Log: "2026-12-12" row.

## 2026-12-09: People module, child profiles (branch `feat/child-profiles`, not merged yet)

- **What:** `organizations/{orgId}/people/{personId}` documents (name, date of birth, and one contact with name, phone and optional email) with add, edit, archive and restore in the People module. Rules: any member reads, only the owner writes, nobody deletes; one update rule covers edit, archive and restore.
- **Why:** check-in and voice logging both need people to exist first. The collection is called `people` (not `children`) so the same module and data work for every kind of care; the screen wording changes with the care type.
- **Decisions:** stored under the organization; contact is a name plus a required phone and optional email; phone is stored normalized (`+12069871243`) and shown with dashes; editing is included; archive now, permanent delete after check-in. The Java backend is not involved, the rules are the only lock.
- **Consequence to remember:** the module ids, care types and these field limits now live in `modules.ts`, `firestore.rules` and the backend lookup (organization data only); the phone and email patterns live in `contact.ts` and `firestore.rules`.
- Decisions Log: "2026-12-09" rows.

## 2026-12-07: Java backend skeleton (branch `feat/backend-skeleton`, not merged yet)

- **What:** a Spring Boot service in `backend/` that verifies a Firebase sign-in token on every request and answers three endpoints: `GET /api/health` (public), `GET /api/me`, `GET /api/organization`. It reads Firestore with the Firebase Admin SDK.
- **Why:** the browser can not safely do some future work (voice processing, summaries, anything with a secret key), so a server we control is needed. The skeleton proves the hard first part: knowing who is calling and checking what they may see.
- **Decisions:** Firestore stays the database and the browser keeps writing directly under security rules (keeps Firestore's offline cache for the planned kiosk); the backend only handles what rules can not. Maven, Firebase Admin SDK for token checks, local-only hosting for now.
- **Consequence to remember:** the Admin SDK ignores Firestore security rules, so the permission checks in Java are the only permission layer for anything the backend reads. The live Vercel site does not call the backend yet, and can not until the backend is hosted.
- Decisions Log: "2026-12-07 Backend direction" rows.

## 2026-12-06: Organizations and modules (merged, PR #11) and app layout (PR #12)

- **What:** `organizations/{orgId}`, `organizations/{orgId}/members/{uid}` and `users/{uid}.orgId`, written in one batch; the signed-in app at `/app` built from the organization's enabled modules; a second route group with a minimal header and footer.
- **Why:** one URL for every care type, with the care type deciding the default modules.
- Decisions Log: "2026-12-06" rows.
