# Deploying CareForAll

What runs where, what you have to do by hand, and how to check each step. Written 2026-12-14 on `feat/ship-readiness`.
Nothing in here has been done on the real Firebase project or a real host by the agent: every step below that touches
the console, a host or Vercel is yours, and "Verified" notes say exactly what was and was not tried.

## What runs where

| Part | Where | Status |
| --- | --- | --- |
| Website (React) | Vercel (deploys from `main`) | live |
| Accounts and data | Firebase Authentication and Firestore, protected by `firestore.rules` | live; the rules are pasted into the console by hand |
| Backend API (Java, Spring Boot) | **not hosted yet** | the image builds (see below); where it runs is your decision |

The website works without the backend: sign-in, people, check-in and manual daily-log entries talk to Firebase directly.
Only **"Interpret" in the Daily log** and the **Patterns** screen need the backend.

## Do these in this order

1. **Firebase console, Authentication, Sign-in method: switch on "Anonymous".** Shared tablets sign in anonymously to
   show a pairing code. (Every other rule refuses anonymous identities, see `signedIn()` in `firestore.rules`.)
2. **Publish the final `firestore.rules`** (Firestore Database, Rules, paste, Publish) **before** merging the frontend
   pull requests. The new rules only add collections and allow-list entries, so the existing features keep working;
   merging first would make "Pair a tablet", "Check in" and "Save entries" fail with "permission denied". The console
   refuses rules that do not compile, so a problem shows at publish time and changes nothing.
3. **Merge the pull requests in the order in `CLAUDE.md` ("MVP delegation")**, each as a squash merge. Vercel redeploys on each.
4. **Host the backend** (next section), then set the Vercel variable **`VITE_API_URL`** (Production and Preview) to its
   address with no trailing slash, and redeploy. Until then the two backend features say they are not set up.
5. **Firebase console, Authentication, Settings, Authorized domains:** make sure `localhost` and the Vercel domain are listed.
6. **Optional clean-ups:** a Firestore TTL policy on `pairingCodes.createdAt` (expired codes are never deleted by the app);
   delete test accounts and test data; restrict the web API key to your domains; look at App Check.

## Hosting the backend

The container image is `backend/Dockerfile` (two stages: build with Maven, run on a slim Java 25 runtime, non-root user).

```bash
docker build -t careforall-api backend
```

### Settings (environment variables)

| Variable | Needed | Meaning |
| --- | --- | --- |
| `FIREBASE_PROJECT_ID` | yes | The Firebase project this API serves. The service refuses to start without it. |
| `CAREFORALL_CORS_ORIGINS` | yes | Comma-separated list of website origins allowed to call the API, for example `https://frontend-pink-eight-29.vercel.app`. Default is `http://localhost:5173` (local development only). |
| `CAREFORALL_ENV` | set by the image to `prod` | With `prod`, the service **refuses to start if any Firebase emulator variable is set** (the Auth emulator accepts unsigned tokens, so one left on by mistake would let anyone forge a login). |
| credentials | yes, in production | A Google service account that may read Firestore and verify ID tokens: either `GOOGLE_APPLICATION_CREDENTIALS` pointing at a key file mounted as a secret, or (best) the host's own identity if it runs on Google Cloud. **The key is a secret: never in git, never baked into the image.** |
| `PORT` | optional | Port to listen on (default 8081). Most hosts set it for you. |

The API has one public address, `GET /api/health`, which a host can use for health checks. Everything else needs a Firebase ID token.

### Where to run it: the options (the choice is yours)

| Option | What it is | Credentials | Notes |
| --- | --- | --- | --- |
| Google Cloud Run | Runs the container, scales to zero | Uses the service's own Google identity: no key file at all | Same Google account as Firebase; a free monthly allowance exists; cold starts after idle |
| AWS (App Runner, or ECS on Fargate) | Runs the container on AWS (your stated plan) | A service-account key stored in AWS Secrets Manager and mounted as a file, or workload identity federation (more setup) | Learning value for AWS; you carry a long-lived key unless you set up federation; cost is not free |
| Fly.io or Render | Simple container hosts | A service-account key as a secret | Least setup; small monthly cost; a key to protect |
| Your own machine | `docker run` | Key file | Not suitable for the live site (the site cannot reach it) |

Check each provider's current free tier and terms yourself; none of the prices here were verified.

### Run the image yourself

Against the **Firebase emulators** (for a local test):

```bash
docker run --rm -p 8081:8081 -e CAREFORALL_ENV=local -e FIREBASE_PROJECT_ID=demo-test \
  -e FIRESTORE_EMULATOR_HOST=host.docker.internal:8080 -e FIREBASE_AUTH_EMULATOR_HOST=host.docker.internal:9099 \
  -e CAREFORALL_CORS_ORIGINS=http://localhost:5173 careforall-api
```

Against the **real project** (a service-account key file you downloaded, kept out of git):

```bash
docker run --rm -p 8081:8081 -e FIREBASE_PROJECT_ID=<your project id> \
  -e CAREFORALL_CORS_ORIGINS=https://<your site> \
  -e GOOGLE_APPLICATION_CREDENTIALS=/secrets/key.json -v /path/to/key.json:/secrets/key.json:ro careforall-api
```

### Check it after it is up

```bash
curl https://<backend>/api/health            # {"status":"ok"}
curl -i https://<backend>/api/me             # 401: no token, no access
```

Then, signed in on the real site with `VITE_API_URL` set: open Daily log, type a note, press Interpret; open Patterns.
**Never proven yet:** that the backend rejects a token with a forged signature (the emulator does not check signatures, so
only the real Firebase can show it), and a real service-account key (see the numbered list of not-verified items in `CLAUDE.md`).

## When something does not work

| You see | Most likely cause |
| --- | --- |
| "Pair a tablet" says it can't sign in | Anonymous sign-in is not switched on (step 1) |
| "You don't have permission to do that" on a new feature | The final `firestore.rules` are not published (step 2) |
| "Interpret" or Patterns says "isn't set up" | `VITE_API_URL` is missing on Vercel, or the site was not redeployed after setting it |
| They say "couldn't reach" | The backend is down, or its `CAREFORALL_CORS_ORIGINS` does not list the website's exact origin (scheme, host, no trailing slash) |
| Backend refuses to start | A missing `FIREBASE_PROJECT_ID`, or an emulator variable set while `CAREFORALL_ENV=prod` (the message names it) |
| Backend answers 503 | It could not reach Firestore or Google's key server (it never says 403 for that) |
