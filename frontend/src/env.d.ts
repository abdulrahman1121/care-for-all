// Typed names for the environment variables we read (Vite only exposes names that start with VITE_).
interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  readonly VITE_USE_FIREBASE_EMULATORS?: string;
  /** Base URL of the Java backend, no trailing slash. Missing = backend features say they are unavailable. */
  readonly VITE_API_URL?: string;
  /** Dev only: where the local emulators listen, if not on the default ports (9099 and 8080). */
  readonly VITE_EMULATOR_AUTH_PORT?: string;
  readonly VITE_EMULATOR_FIRESTORE_PORT?: string;
}
