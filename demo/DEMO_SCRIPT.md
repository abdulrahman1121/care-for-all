# CareForAll demo script (about 2 minutes)

A walkthrough of the real app, from the public home page to the Patterns screen, using **fake data only**. The video has on-screen captions (burned in) and no audio. This file holds the same captions plus a longer spoken version, in case you want to record a voice-over.

Files in this folder:

| File | What it is |
| --- | --- |
| `CareForAll-demo.mp4` | The video (1280x720, 25 fps, about 1:57, captions burned in, no audio) |
| `CareForAll-demo.webm` | The same recording before conversion (plays in Chrome, Firefox, VLC) |
| `captions.srt` | The captions as a subtitle file (upload alongside the video if a site wants real subtitles; timing is within about a second of the burned-in ones) |
| `DEMO_SCRIPT.md` | This file |
| `recording/record.mjs` | The script that drove the browser and made the recording (see "How it was made") |

## Timeline

| Time | On-screen caption | Spoken version (for a voice-over) |
| --- | --- | --- |
| 0:00 to 0:03 | CareForAll: attendance, daily logs and care needs, without the paper. | CareForAll is a web app that replaces paper logs for care organizations: attendance, daily activity, and each person's needs. |
| 0:03 to 0:06 | Choose who you care for. The whole page picks up that care type's colours. | It starts at the front door. Pick who you care for and the whole page shifts to that care type's colours. |
| 0:06 to 0:12 | Staff can speak a note and see it turn into structured entries. | Staff can speak a note and watch it become structured entries. We'll do exactly that in a minute. |
| 0:12 to 0:19 | Each care type has its own page, with tailored features and a sample day. | Each care type gets its own page, with tailored features and a sample day. We'll choose childcare. |
| 0:19 to 0:26 | Sign up takes an email and password. | Signing up takes just an email and a password. |
| 0:26 to 0:31 | Then register your organization and pick the kind of care. | Next you register your organization and choose the kind of care. That choice sets up the right tools. |
| 0:31 to 0:35 | The signed-in app is built from tools, tailored to childcare. | The signed-in app is built from tools. Here, the childcare set: children, check-in, daily log and patterns. |
| 0:35 to 0:48 | People: add each child with one emergency contact. Phone numbers get a country picker. | Under Children, you add each child with a guardian and a phone number. Everything is checked as you type, and again by the database rules. |
| 0:48 to 0:51 | Check-in: a shared tablet opens /kiosk and shows a one-time pairing code. | Check-in runs on a shared tablet. It opens /kiosk and shows a one-time pairing code. |
| 0:51 to 0:58 | The owner types the code to pair it. A tablet only ever sees first names and last initials. | The owner types the code to pair it. The tablet only ever receives first names and last initials, never birth dates or phone numbers. |
| 0:58 to 1:04 | The tablet switches by itself. Staff tap a name, then confirm. It keeps working offline. | The tablet switches by itself to a roster. Staff tap a name, then confirm. |
| 1:04 to 1:11 | No internet? Taps are kept on the tablet. (Connection cut here.) | Now the internet drops. The tablet says so, and a tap on Grace is still saved on the tablet, marked 'waiting to be sent'. Nothing is lost. |
| 1:11 to 1:14 | When the connection returns, the tap is sent once, with nothing lost or doubled. | When the connection returns, the tap is sent exactly once and the notice clears. |
| 1:14 to 1:17 | The owner's Today view updates live, and can fix mistakes by hand. | Back in the app, the Today view shows both children here, and the owner can fix a mistake by hand. |
| 1:17 to 1:24 | Daily log: type a note the way you would say it, then press Interpret. | Now the daily log. Type a note the way you'd say it, and press Interpret. |
| 1:24 to 1:32 | The Java backend proposes entries. Staff review and fix them before anything is saved. | Our Java backend proposes entries: who, what kind, how it went, and nap minutes. Staff review and fix them. Nothing is saved until they confirm. |
| 1:32 to 1:45 | Or dictate. (Speech is simulated in this demo; real use needs a microphone.) | Or dictate. In this demo the speech is simulated; real use needs a microphone, and the app asks consent first because the browser's speech service hears the voice. |
| 1:45 to 1:48 | Patterns: the app watches for changes from a child's usual routine. | Finally, patterns. The app compares each child's last week with their usual routine. |
| 1:48 to 1:53 | Fewer days here, shorter naps, more worrying notes. Always observations, never diagnoses. | Fewer days here, shorter naps, more worrying notes. These are observations from your own records, never diagnoses. |
| 1:53 to 1:57 | CareForAll: less paperwork, more time with the people you care for. | CareForAll: less paperwork, more time with the people you care for. |

## What you are seeing

1. **Marketing pages** (home, then `/childcare`): the real public pages.
2. **Sign up, register an organization, People, Check-in, Daily log, Patterns**: the real signed-in app, clicking through the real screens.
3. **The tablet** (`/kiosk`): the same screen a shared tablet would show, paired live with a one-time code.
4. **Offline check-in:** the browser's network connection is switched off while the tablet is open, Grace is checked in with no connection, then the connection is switched back on. The tablet's own notices ("No internet connection", "1 check-in is saved on this tablet, waiting to be sent") and the owner's Today view are the real ones.

## What is fake or simulated (say this if you present it)

- **All data is made up.** Organization "Sunny Days Childcare", the children (Ada Lopez, Grace Hall, Noah Bennett, Leo Park, and Mia Chen who is added on screen), their guardians, and the phone numbers (the reserved fictional 206-555-01xx range) do not exist. The email `demo.owner@example.com` is not a real address.
- **Four weeks of history were seeded** (naps, concerning notes, check-ins) so the Patterns screen has something to compare. It was inserted behind the scenes right after registration. A real organization would need about five weeks of real use before Patterns shows anything.
- **Speech is simulated.** The Dictate button is real, but the browser's speech recognizer is replaced by a script that "hears" one fixed sentence, because a recording cannot use a microphone. Real dictation sends the voice to the browser maker's speech service (the app explains this and asks consent first).
- **The "internet drop" is a switch, not a real outage.** The recording tool turns the browser's network off and on. It shows the same code path a real outage would, but the outage in the video lasts about seven seconds. A real tablet reloaded while offline needs a service worker, which is not built, so the video keeps the tablet page open (as the caption implies).
- **It runs on a local test setup,** not the live site: Firebase emulators (never the real Firebase project) and the Java backend running on the same computer. The live site cannot use Interpret or Patterns until the backend is hosted.
- **Every pause is scripted,** so each run lands within a few seconds of the same length.

## What the demo does not show

What happens when something fails apart from the offline tap (errors, timeouts, a refused save), staff accounts (only an owner exists), and the privacy page. The Patterns thresholds and the note interpreter's word lists have only been tried on made-up data.

## How it was made

`recording/record.mjs` uses Playwright to drive a browser against local emulators and the local backend, injects the cursor and the captions into the page, and records the page. To redo it you need the emulators, the backend and the frontend dev server running with the settings in `DEPLOY.md` and the README (project id `demo-kiosk-ui`, Firestore emulator on port 8280, Auth emulator on 9299, dev server on 5199, backend on 8081), then `npm install playwright` in a scratch folder and run the script. It deletes everything in the emulators first, so never point it at a real project.
