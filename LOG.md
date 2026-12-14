# Build journal

## Planned (not implemented yet)

- [x] Publish the new `firestore.rules` in the Firebase console and test registration once on the live site (done 2026-12-06 by me; delete the test account and organization if I haven't yet)

- [ ] Set the custom action URL in the Firebase console so password-reset emails link to our own page: Authentication, Templates, edit an email type, customize action URL, `https://frontend-pink-eight-29.vercel.app/reset-password`

- [x] Convert the frontend to TypeScript (2026-11-22)
- [x] Finish the sign-in deliverable: rules published, Firebase variables on Vercel, and I report that sign-in works (2026-11-29)
- [ ] Clean up before real users: delete my test accounts and data from the Firebase project, restrict the API key to my domains, look at App Check, and decide whether to use a separate Firebase project for development
- [x] Merge the Vercel deploy fix and check that refreshing /senior-care works on the live site (2026-11-22)
- [ ] Pick my "new and unique" tool
- [ ] Interview the childcare operators I know (questions are in the brainstorm summary)
- [x] Decide the org-type architecture (shared core plus pluggable modules, 2026-12-06)
- [ ] Child profiles: built, waiting for my typed pieces, review and merge (see In Progress)
- [ ] Check-in on a shared tablet, in four stacked branches: (1) anonymous guard + roster (built, see In Progress), (2) kiosk pairing and screen, (3) check-in events with the offline cache, (4) service worker so the page loads offline. Then voice logging
- [ ] Backfill button (or just edit each old test person once) so people saved before the roster appear in it
- [ ] Notes about a person (allergies and so on): its own design later, because free text is the most sensitive data
- [ ] Permanently deleting a person, once check-in exists
- [ ] Decide where to host the backend (AWS is the plan) and how to keep its service-account key secret
- [ ] Phase 1: org signup with type selection, child profiles, classrooms, staff accounts, kiosk check-in/out, manual activity logging
- [ ] Phase 2: voice logging and a daily summary for parents
- [ ] Phase 3: pattern-change alerts
- [ ] Replace photo placeholders and the placeholder logo

## In Progress

- MVP chain (the agent designs it, I approve PRs): kiosk pairing, check-in, typed logging, voice logging, pattern insights, and the backend pieces behind them. Branches `feat/kiosk-pairing`, `feat/check-in`, the two backend branches `feat/activity-logging`, `feat/voice-logging` and `feat/pattern-insights` are built; see CLAUDE.md "MVP delegation" for the order of the eight PRs.
- Adding staff (invite code) is still open, and voice logging comes after check-in.

## Changelog (done)

- **2026-12-14 (later)** — Check-in works: on the paired tablet I tap a name, then Check in; the owner's Check-in page shows who is here and has buttons for doing it by hand. It also works with no internet: taps are saved on the tablet, survive a reload, and are sent exactly once when the connection returns. A real-browser test caught a bug the code tests could not (the tablet couldn't see its own unsent tap, because I asked the database for "today" by the server's time, which an unsent tap doesn't have yet), so days and ordering now use the tablet's own clock reading and the server time stays as the audit record. I cut the connection with a small proxy to test this. 237 rules and code checks pass across the repo, and I broke the check-in rules 16 ways (14 caught; the other 2 are extra safety lines).

- **2026-12-14** — I handed the agent the rest of the MVP: finish check-in on the shared tablet, add logging by typing and by voice, and add a first version of pattern-change tracking, all using the backend, with the agent choosing the designs and me approving PRs. First piece built: pairing a tablet. A tablet opens `/kiosk`, signs in anonymously and shows an 8-character code; I type it in the new Check-in page and the tablet switches to a list of first names and last initials. Removing a tablet makes it show a new code at once. The tests found that a browser can't send "server time plus 15 minutes", so the expiry check moved into the approval rule. I also moved all the rules tests into the repo (`rules-tests/`), so they are no longer lost in a scratch folder. 193 checks pass, and I broke the rules on purpose 17 ways and each break was caught. Not tried: the real project, which needs anonymous sign-in switched on in the Firebase console, and a real tablet.

- **2026-12-13** — Started check-in on a shared tablet, which will take four steps. I chose a "kiosk session" (the tablet gets its own limited identity and a pairing code the owner approves), a minimal roster (first name and last initial only, so a lost tablet can't show birth dates or phone numbers), an event log for check-ins, offline support through Firestore's cache in a separate instance, and I switched to storing both the server time and the tablet's own clock, after the agent pointed out an offline tap would otherwise be recorded at sync time. Step 1 is built: every saved person now also writes a roster entry in the same batch, and the security rules refuse anything that doesn't match, and refuse anonymous sign-ins everywhere (the tablets will use those later). I asked the agent to take over my typing todos for this step. The tests found that the rules count text in UTF-16 units, so last names starting with rare characters or emoji needed a special case. 122 rules checks and 20 code checks pass on the emulators, and I broke the rules on purpose 16 ways and the code 3 ways (the two that slipped through are extra safety lines other rules already cover). I also clicked through the People screens in a browser against the emulators (add, edit, archive, restore, a last name starting with a rare character, an old person with no roster entry, and a save refused for a non-owner) and the database matched every time. Not tried: the real project. Note for when I merge: publish the new rules and deploy the frontend close together, because adding or editing people fails in between.

- **2026-12-12** — Fixed the phone box. While testing People I found two annoyances: editing a number I'd already typed was awkward (the cursor jumped to the end), and I could save a US number without its country code. Now there is a country picker (United States by default, with the full list of countries), the box leaves my text alone while I type and tidies it when I leave, a pasted number that starts with + picks the right country, and a number with too many digits is refused with a message instead of being quietly cut. I typed three of the functions myself: one that splits a saved number back into country and number, one that checks a number is complete, and one that works out what someone meant when they pasted an international number. The tests found one real bug (a saved UK number would have shown "Guernsey" in the picker), which is fixed.

- **2026-12-09** — Built child profiles: the owner can add a person (a child, resident or participant) with their date of birth and one contact (name, phone with country code, and an optional email), edit them, archive them and bring them back. I decided where the data lives (under the organization), what to store (no free-text notes yet, because that is where health details end up) and that nothing is deleted until check-in exists. The phone box adds dashes as you type and shows exactly what will be saved. Everything is checked twice, once in the browser to help the person and once by the security rules, which are the real lock. I broke the rules and the code on purpose 24 ways and every break was caught except one extra safety line that other rules already cover. I also tried it in a browser against the local emulators, including a database that goes down, a damaged record and an account that isn't an owner. I typed three pieces myself (the owner rules and people rules, the phone and email checks, and the save functions) and they passed review. Still to do: publish the rules before merging, and a real-project test.

- **2026-12-08** — Photos on the marketing pages now fade in over a soft grey box instead of popping in late. The cause: the page is built by JavaScript, and the browser only learns about a photo after that script has run, so the photo download starts after the text is already on screen. I chose the fade (option B) over a full-screen loading screen, and I'm not recompressing the photos or changing cache headers. I typed the load logic in `Photo.tsx` myself. The agent tested it in a scratch copy with slow photos (the box shows at once, the photo fades in when it arrives), a photo that fails (the placeholder shows, no broken icon), and a cached photo (no flash). On Slow 4G in my own Chrome I saw the grey box. I tried to block a photo in DevTools to see the placeholder myself, but I blocked the `?import` request by mistake and blanked the app until I removed the rule, so the failure case is proven only by the agent's test. Not tried: Safari, Firefox, the live site.

- **2026-12-07** — Started the Java backend: a Spring Boot service that checks who is calling (the Firebase sign-in token) and tells them their organization, with `/api/health`, `/api/me` and `/api/organization`. I chose to keep Firestore as the database with the browser writing to it directly (so it can work offline later) and use the backend for what the rules can't do. I typed three pieces myself: the token filter, the organization lookup (the permission check) and the security tests. 32 tests pass on Spring Boot 4.2.0 and 4.1.3, and I broke the code on purpose four ways to prove the tests notice. I ran the real service against the emulators with curl, including a dead database (503, not 403). Not proven: a forged token signature (the emulator doesn't check them), hosting, or anything on the live site, which doesn't call the backend. Also created the `architecture/` folder with diagrams of how data moves.

- **2026-12-06** — Took the Childcare / Senior care / Disability support links out of the header once someone is inside the app, so nobody gets confused about where they are. It applies to the app, registration and account pages, the logo now goes back to the app, and the footer there is slimmed down. I typed the route grouping myself. Public pages still have the full header, even when I'm signed in. I tried it in a browser on my computer, on desktop and phone width, but not with the keyboard.

- **2026-12-06** — Added organizations and modules. A new account now registers its organization (name and kind of care) first and then lands in an app whose menu comes from the tools its organization has turned on; "Children" becomes "Residents" or "Participants" by care type. I chose the shared-core-plus-modules design, and I typed the security rules for organizations, the module registry and the registration write myself. They passed 52 rules checks and 12 function checks on Firebase's local emulators, and I tried it in a browser, including a crashing module and a lost connection. Not tried: the real project, which needs me to publish the rules first.

- **2026-12-03** — Rewrote the README so it says what works today (accounts, password reset, privacy page, the early access form that isn't connected) and what isn't built, with setup steps for sign-in. Also fixed this journal: it still said the privacy page and password reset were waiting to be committed, but both were already merged (PRs #8 and #9).

- **2026-11-30** — Built password reset on our own pages. A known and an unknown email get exactly the same message, so nobody can use the form to find out who has an account. It's tested on Firebase's local emulators: the link, the new password, the old password refused, and the dead-link cases. I still have to set the custom action URL in the Firebase console, and the agent did my typing tasks again.

- **2026-11-30** — Added a privacy page and the first phase of the early access form. The form is on purpose not connected: its submit button is disabled and a notice says early access isn't open yet, so nobody thinks they signed up when nothing was saved. The agent did my typing tasks this time because I only have 2 hours.

- **2026-11-29** — The sign-in deliverable is done: the photos PR is merged, I put the Firebase variables back on Vercel, and sign-in works for me. I had removed them because Vercel warned about the `VITE_` names. The agent showed they have to be there for Firebase to work in the browser, and that my data is protected by the security rules, which refuse strangers on the live database.

- **2026-11-29** — Added real photos to the senior care and disability support pages, two each: a hero photo and a second photo next to "A day, at a glance". I picked them (no wheelchair-focused ones), the agent checked each licence first, and I typed the photo data and the data-type changes. Credits are on the pages and in `CREDITS.md`.
- **2026-11-29** — Added a second photo to the childcare page too (toy cars on a play mat, children out of focus), so all three care-type pages match. I picked it from three options and typed the data edits myself.

- **2026-11-22** — Built sign-in, sign-up and an account page with Firebase (email and password, or Google), with the organization name stored in Firestore. I typed the security rules and the friendly error messages myself. It was tested against Firebase's local emulators, not my real project: the Google sign-in round trip and the real project still need a manual test.

- **2026-11-22** — Added real photos to the home page and the childcare page (Unsplash, licence checked, credits shown on the page and in `CREDITS.md`). If a photo fails to load, the placeholder shows instead. I created the photo data file, and the agent finished the rest of my todos so I could focus on Firebase.

- **2026-11-22** — Converted the frontend to TypeScript with strict mode, and type errors now fail the build. I typed three pieces myself: the `OrgType` data types, the check that the `#root` element exists, and the check on the saved text size. The deploy fix is merged and refreshing a sub-page now works on the live site.

- **2026-11-22** — Decided: use TypeScript, focus on childcare for the next deliverable, keep my commit email (I'll make the repo private in a few weeks), and make the `architecture/` folder once we have enough backend work. Committed the deploy fix.
- **2026-11-15** — Put the site online on Vercel. GitHub Pages needs a public repo on a free account and a `/care-for-all/` prefix, so I switched. I typed the router `basename` line myself. The live site works, but refreshing a sub-page gave a 404 until the `vercel.json` fix is merged.
- **2026-11-15** — Committed the scaffold and the home page, pushed, and squash-merged PR #1.

- **2026-11-15** — Renamed the app from "Carelog" to CareForAll, added a `.gitignore`, and set up git on `main` (GitHub repo `care-for-all` comes next). I wanted a real name and a safe place for the code before building more.
- **2026-11-15** — Built the home page (hero with "Who do you care for?", colour-shifting accent, voice-log preview, how it works, footer) and one landing page template for all three care types. I wanted something I could see before deciding on core features.

## Decisions & Open Questions

- **Childcare first.** I know people who run childcare and saw them logging by hand.
- **My three differentiators:** offline kiosk check-in, hands-free voice logging, pattern-change alerts.
- **React + Vite + React Router, styled with Tailwind.** A plain frontend keeps a clean split from my Spring Boot backend, and Tailwind keeps design tokens in one place.
- **Design inspired by brightwheel and Papa**, plus my own touches: colours that follow the chosen care type, a voice-log preview and a text-size control.
- **TypeScript, strict, and type errors block the build.** I chose all three (2026-11-22). A type error can now stop a deploy, but the old version stays live.
- **Childcare only for the next deliverable.** Senior care and disability support keep their landing pages but get no new work.
- **The deliverable has a 2-hour deadline,** so I dropped Request early access from it. Sign-in uses Firebase (email and password or Google) with Firestore for the organization name, and the Spring Boot backend comes later.
- **Photos from Unsplash.** I picked two, and the agent checked each one's licence page first, because some "free" search results are actually paid Unsplash+ photos.
- **More than one photo per page.** Senior care and disability support each have a hero photo and a day photo. Stock photos of disability are narrow, so I stayed away from labelling anyone's condition in the alt text.
- **The Firebase config stays in `VITE_FIREBASE_*` variables on Vercel.** They're public by design, and the security rules protect the data. Still to do later: clean out test accounts, restrict the API key, and consider a separate Firebase project for development.
- **Early access starts as a form that says it isn't open yet.** A form that looked like it worked while saving nothing would mislead people. Storing requests comes later.
- **A reset form must look the same for every email.** If it said "no account with that email" it would tell strangers who has an account. It only shows errors that say nothing about an account (offline, too many tries).
- **One shared app, with tools that switch on per organization.** It avoids copying pages for each kind of care, but the first version stays tiny (two placeholder tools) so I learn what a tool really needs before designing a big system. Marketing pages stay as they are and the app lives at `/app`.
- **Owner only for now.** Each organization has one member, its owner. Adding staff needs invites, which are unsafe by email until I require email verification, so that is later.
- **Shared-tablet check-in, step 1.** Kiosk session (C), pairing code with anonymous sign-in (C1 A), a minimal roster collection instead of letting the tablet read full records (C2 B), event log (D2), Firestore's offline cache in its own Firestore instance (D3 A, N2), both server and tablet time (N1), and four stacked branches (N3). The agent warned that a check-in will name the tablet and not the staff member, and that the offline cache doesn't make the page itself load offline (that's step 4).
- **The kind of care can't be changed after registering.** The rules don't allow updates yet, and the page says so. I'll revisit when owners need to edit.
- **The app has its own plain header and footer.** The router decides which pages are "the app" (`/app`, registration and account), so there's one place to change. `/privacy` keeps the marketing header even when I open it from the app.
- **Keep Firestore as the database, backend beside it (not in front).** The browser keeps writing straight to Firestore under the security rules, because that is what lets the kiosk work offline later. The backend handles what rules can't. The cost is that there are two permission systems to keep right.
- **The backend's own checks are the only lock on what it reads.** The Admin SDK ignores Firestore's rules, so the Java permission check got the hardest tests. Bad token means 401, "couldn't check right now" means 503, and a database problem is never 403.
- **Photos fade in over a grey box; no loading screen.** A loading screen would hide text that is readable right away to cover a delay of a split second, and it needs a timeout so one failed photo can't hang the page. I'm not compressing the marketing photos and not adding long cache headers (Chrome already re-checks cheaply with a 304). The cost: the text still arrives before the photos, so it's smoother, not simultaneous.
- **Backend is local only for now.** The live site can't use backend features until I host it. Maven, the Firebase Admin SDK for token checks, Java 25 and Spring Boot 4.2.0 are my choices.
- **Check-in by tapping a name on a shared tablet.** Build order: skeleton, child profiles, check-in, voice.
- **People are stored under the organization, in a collection called `people`.** One module and one data shape work for every kind of care, and only the screen words change. Nothing can be deleted yet, only archived.
- **A contact needs a name and a phone number; the email is optional.** Phone numbers are accepted from any country and checked by length, so a US number typed without its leading 1 slips through as a foreign number. The form warns about it, but it is a known weakness.
- **Notes come later.** Free text is where allergies and health details end up, and security rules can't tell what someone typed, so it needs its own design.
- **The privacy page must stay true.** It lists only what the site collects today, and I update it whenever a new feature collects something new (child profiles will).
- **Vercel for hosting.** Free GitHub accounts can't use Pages on a private repo, and Vercel serves the site from the root.
- Open: Which unique tool? Offline-first in Phase 1 or later? What the next deliverable has to show, and by when?

## Reflections & Lessons Learned

- **A single-page application (SPA)** loads one HTML page and React swaps the content as you move around, like a stage crew changing sets without the audience leaving.
- **CSS variables resolve where they're declared.** Our per-org colours first didn't work because the theme variable pointed at another variable from `:root`. Overriding the theme variable itself on a wrapper fixed it.
- **A 200 response doesn't mean it's my site.** The URL the agent guessed answered, but it was someone else's project (its title said "Vite + React"). Check the title and file names against my own build.
- **GitHub Pages and React Router.** Pages has no server routing, so refreshing `/senior-care` is a 404 unless a fix is added. Vercel needs one small `vercel.json` rewrite for the same reason.
- **Types are documentation the computer checks.** Deleting one field from the org data, or the check that `#root` exists, now turns into a red error instead of a blank page. A type error also stops `npm run build`, so it can't reach the live site.
- **Saved values can't be trusted.** localStorage can hold anything, so the text-size setting now checks the saved value and falls back to normal.
- **"Free" in a search result isn't proof.** Three of the eight "free" Unsplash results were paid Unsplash+ photos. The licence field on each photo's own page is what settles it. And a free licence still doesn't mean the people in the photo agreed to appear in a commercial product.
- **Security rules are the real lock.** Anyone can open the browser tools and send their own requests, so the Firestore rules decide who can read or write, not the app's code. I tested mine with 16 allow-and-deny cases before publishing.
- **A test only proves something about what it ran against.** The emulator can't complete a Google popup in this browser, so Google sign-in is still unverified, and nothing was tested against my real Firebase project yet.
- **Plan for the half-finished case.** A person can be signed in without a saved organization name (Google, or a failed save), so the account page handles "no name yet" as a normal state.
- **Pinning dependency versions** (and avoiding brand-new releases) protects against a package update quietly breaking things or carrying malicious code.
- **Two ways a check can fail, two answers.** "This token is bad" (401) and "I couldn't check it right now" (503) are different. If both were 401, Google's key server hiccuping would sign everybody out.
- **An admin key skips the rules.** The Firebase Admin SDK is the server acting as itself, so Firestore's security rules don't apply to it. The Java code is the only lock there, which is why that code and its tests mattered most.
- **A test that can't fail proves nothing.** I broke the security code on purpose in four ways and each time a specific test went red. One of my first tests for forged signatures was too weak, so I replaced it and wrote down what the emulator can't prove.
- **Never trust a stored id.** `orgId` in a user's document is something they wrote themselves, so the backend only treats it as a place to look, checks it against a strict pattern before building a path, and then requires the membership document.
- **A safety net for a dangerous shortcut.** The emulator accepts unsigned tokens, so the service refuses to start in production if an emulator setting is present.
- **Check the same thing twice, in two places.** The browser checks help a person fix a typo, but anyone can skip the form, so the security rules repeat the checks. I wrote a test that reads the patterns out of the rules and compares them with the browser's.
- **Tests that never fail prove nothing, again.** I weakened the rules and the code 24 ways. One safety line was not caught, and that was honest information: another line already did the same job.
- **A retry must not create a second person.** The new person's id is made once when the form opens and reused, so pressing Save twice, or retrying after a timeout, can only ever touch the same record.
- **A timeout is not a failure.** When the database was unreachable the save gave up after 15 seconds and said it couldn't confirm, but after reconnecting the write did go through. So the message says to check the list first, and the list shows the person as "Saving…".
- **Dates are not times.** A birth date is stored as plain text because a timestamp would shift by a day in some time zones.
- **Don't trust a green test.** A test of mine failed because my expectation was wrong, not the code. It taught me a real limit: a phone number typed without its country code can't be told apart from a short foreign number.
- **Ambiguity is a design problem, not a typing problem.** A ten-digit number without a country code could be a mistyped US number or a real number from another country (Denmark's are eight digits plus its code). No amount of cleverness in the text box can tell them apart, so the fix was to ask: the country picker removes the guess.
- **A saved value should be reversible.** To edit a saved number we have to split it back into country and number. That only works because no calling code is the beginning of another one, so I wrote a test that proves it.
- **Don't change what the user typed while they're typing.** The cursor jump came from rewriting the text on every keystroke. Doing the tidy-up when the box is left is simpler than trying to put the cursor back.
- **When two countries share a code, pick one on purpose.** Guernsey, Jersey, the Isle of Man and the UK all start with 44. Without an explicit choice, the first one alphabetically won.
