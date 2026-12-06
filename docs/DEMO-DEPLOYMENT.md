# Live demo login deployment

Demo logins are shown on the live login page only when `NEXT_PUBLIC_DEMO_APP_URL`
is set. Set it to the URL of a separate deployment of this app, then redeploy the
live app so the public environment variable is included in its build.
The login page exposes only the Admin and Customer demo accounts.

On the demo deployment, set:

- `KIRANAPRO_DEMO_MODE=true`
- The Firebase Admin credentials (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`,
  and `FIREBASE_PRIVATE_KEY`)

Demo mode stores its state at `kiranapro_state/demo`; the normal live deployment
continues using `kiranapro_state/primary`. The demo deployment seeds its own
workspace on the first demo login. The live deployment must not have
`KIRANAPRO_DEMO_MODE=true`.

The demo deployment can use the same Firebase project because it uses a separate
Firestore document, or a dedicated Firebase project for stronger isolation. Do
not point `NEXT_PUBLIC_DEMO_APP_URL` at the live deployment: demo logins are
rejected there.
