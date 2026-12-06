import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  GoogleAuthProvider,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  verifyPasswordResetCode,
  type User,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { firebase } from "../lib/firebase.ts";
import { authErrorMessage } from "../lib/authErrors.ts";
import { parseOrganization, type Organization } from "../lib/organization.ts";

export const ORG_NAME_MAX = 80; // keep in sync with firestore.rules

export type AuthStatus = "unavailable" | "loading" | "signed-out" | "signed-in";
/*
  Where the signed-in person stands with their organization:
  loading: still asking Firestore; error: the question failed (offline, no permission);
  none: no organization registered yet (a normal state for every new account);
  ready: loaded; broken: their profile points at an organization we can't open or understand.
*/
export type OrgStatus = "loading" | "error" | "none" | "ready" | "broken";

interface AuthValue {
  status: AuthStatus;
  user: User | null;
  organization: Organization | null;
  orgStatus: OrgStatus;
  orgError: string;
  /** The organization name some early test accounts saved before organizations existed; only used to pre-fill the form. */
  legacyOrgName: string | null;
  signUp(email: string, password: string): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  signInWithGoogle(): Promise<void>;
  signOut(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  checkResetCode(code: string): Promise<string>;
  confirmReset(code: string, newPassword: string): Promise<void>;
  reloadOrganization(): void;
}

const AuthContext = createContext<AuthValue | null>(null);

function requireFirebase() {
  if (!firebase) throw Object.assign(new Error("Firebase is not configured"), { code: "app/unavailable" });
  return firebase;
}

/*
  Holds "who is signed in" for the whole app. Two jobs:
  1. Follow Firebase's sign-in state (onAuthStateChanged).
  2. Load that person's organization from Firestore: users/{uid} says which organization (orgId),
     then organizations/{orgId} holds its name, care type and enabled modules.
  A person can be signed in WITHOUT an organization (every new account starts that way), so
  "none" is a normal state: the app sends them to the registration page.
*/
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!firebase); // with no Firebase there is nothing to wait for
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [legacyOrgName, setLegacyOrgName] = useState<string | null>(null);
  const [orgBroken, setOrgBroken] = useState(false);
  const [orgLoaded, setOrgLoaded] = useState(false);
  const [orgError, setOrgError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!firebase) return;
    return onAuthStateChanged(firebase.auth, (next) => {
      setUser(next);
      setAuthReady(true);
      if (!next) {
        setOrganization(null);
        setLegacyOrgName(null);
        setOrgBroken(false);
        setOrgLoaded(false);
        setOrgError("");
      }
    });
  }, []);

  /*
    Loads the organization. Whenever this effect runs again (a different person, or reloadOrganization()),
    the cleanup sets `cancelled`, so a slower, older load can never overwrite a newer one.
    That is what keeps a just-registered organization from being replaced by an older "none".
  */
  const uid = user?.uid;
  useEffect(() => {
    if (!firebase || !uid) return;
    const db = firebase.db;
    let cancelled = false;
    setOrgLoaded(false);
    setOrgError("");
    setOrganization(null);
    setOrgBroken(false);
    (async () => {
      try {
        const userData = (await getDoc(doc(db, "users", uid))).data();
        const orgId: unknown = userData?.orgId;
        const legacy: unknown = userData?.orgName;
        let org: Organization | null = null;
        if (typeof orgId === "string") {
          try {
            const orgSnap = await getDoc(doc(db, "organizations", orgId));
            org = parseOrganization(orgSnap.id, orgSnap.data());
          } catch (error: unknown) {
            // The rules answer "denied" both when the organization does not exist and when this person is not
            // a member. Either way it means "we can't open it" (org stays null, shown as "broken"), not "try again".
            const denied = typeof error === "object" && error !== null && "code" in error && error.code === "permission-denied";
            if (!denied) throw error;
          }
        }
        if (cancelled) return;
        setLegacyOrgName(typeof legacy === "string" ? legacy : null);
        setOrganization(org);
        setOrgBroken(typeof orgId === "string" && org === null);
        setOrgLoaded(true);
      } catch (error: unknown) {
        if (cancelled) return;
        setOrgError(authErrorMessage(error));
        setOrgLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uid, attempt]);

  const value = useMemo<AuthValue>(() => {
    const status: AuthStatus = !firebase ? "unavailable" : !authReady ? "loading" : user ? "signed-in" : "signed-out";
    const orgStatus: OrgStatus = !orgLoaded ? "loading" : orgError ? "error" : organization ? "ready" : orgBroken ? "broken" : "none";
    return {
      status,
      user,
      organization,
      orgStatus,
      orgError,
      legacyOrgName,
      async signUp(email, password) {
        await createUserWithEmailAndPassword(requireFirebase().auth, email, password);
      },
      async signIn(email, password) {
        await signInWithEmailAndPassword(requireFirebase().auth, email, password);
      },
      async signInWithGoogle() {
        await signInWithPopup(requireFirebase().auth, new GoogleAuthProvider());
      },
      async signOut() {
        await firebaseSignOut(requireFirebase().auth);
      },
      async requestPasswordReset(email) {
        await sendPasswordResetEmail(requireFirebase().auth, email);
      },
      // Resolves with the account's email when the code from the emailed link is valid; rejects if it is expired or used.
      async checkResetCode(code) {
        return verifyPasswordResetCode(requireFirebase().auth, code);
      },
      async confirmReset(code, newPassword) {
        await confirmPasswordReset(requireFirebase().auth, code, newPassword);
      },
      reloadOrganization() {
        setAttempt((n) => n + 1);
      },
    };
  }, [authReady, user, organization, legacyOrgName, orgBroken, orgLoaded, orgError]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside <AuthProvider>");
  return value;
}
