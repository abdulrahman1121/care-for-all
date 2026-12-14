// Turns a Firebase error into a short, friendly sentence. Returns "" when there is nothing to tell the user.
function codeOf(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    return String((error as { code: unknown }).code);
  }
  return "";
}

/*
  True for errors that only happen BECAUSE of what we know about an account (no such user, account disabled).
  The password-reset form must not show these, or it would tell a stranger which emails have accounts.
*/
export function isAccountSpecificError(error: unknown): boolean {
  const code = codeOf(error);
  return code === "auth/user-not-found" || code === "auth/user-disabled";
}

export function authErrorMessage(error: unknown): string {
  switch (codeOf(error)) {
    // With "email enumeration protection" on, a wrong password and an unknown email look the same on purpose.
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "That email and password don't match. Please check them and try again.";
    case "auth/invalid-email":
      return "That doesn't look like a valid email address.";
    case "auth/email-already-in-use":
      return "An account with that email already exists. Try signing in instead.";
    case "auth/weak-password":
      return "Please choose a password with at least 6 characters.";
    case "auth/expired-action-code":
    case "auth/invalid-action-code":
      return "This link has expired or was already used. Please request a new one.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a few minutes and try again.";
    case "auth/network-request-failed":
      return "We couldn't reach the server. Check your internet connection and try again.";
    case "auth/popup-closed-by-user":
      return "The Google window was closed before sign-in finished.";
    case "auth/popup-blocked":
      return "Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.";
    case "auth/cancelled-popup-request":
      return ""; // a second click while a window was already open: nothing to say
    case "auth/operation-not-allowed":
      return "This sign-in method isn't turned on yet.";
    case "auth/unauthorized-domain":
      return "Sign-in isn't set up for this web address yet.";
    case "permission-denied":
      return "You don't have permission to do that.";
    case "unavailable":
      return "We couldn't reach the database. Check your connection and try again.";
    case "app/invalid-org-name":
      return "Please enter an organization name (1 to 80 characters).";
    case "app/invalid-care-type":
      return "Please choose what kind of care you provide.";
    case "app/timeout":
      return "We couldn't confirm that it was saved. Check your connection, then reload this page to see whether it went through before trying again.";
    case "app/invalid-code":
      return "That doesn't look like a pairing code. It has 8 letters and numbers, shown on the tablet.";
    case "app/code-not-found":
      return "We couldn't find that code. Check it against the tablet's screen, or ask the tablet for a new one.";
    case "app/code-refused":
      return "That code has expired or was already used. Ask the tablet for a new code.";
    case "app/invalid-tablet-name":
      return "Please give the tablet a name (1 to 40 characters), for example Front desk.";
    case "app/pairing-failed":
      return "We couldn't make a pairing code. Check the connection and try again.";
    case "operation-not-allowed":
      return "Anonymous sign-in isn't turned on in Firebase yet (Authentication, Sign-in method).";
    case "api/not-configured":
      return "The note assistant isn't set up on this site yet. You can still add entries by hand.";
    case "api/unreachable":
      return "We couldn't reach the note assistant. Check your connection. You can still add entries by hand.";
    case "api/timeout":
      return "The note assistant took too long to answer. Try again, or add entries by hand.";
    case "api/unauthorized":
      return "Your sign-in has expired. Please sign in again.";
    case "api/forbidden":
      return "You don't have access to that organization's information.";
    case "api/no-organization":
      return "Your account has no organization yet.";
    case "api/bad-request":
      return "That note can't be read. Please type between 1 and 2000 characters.";
    case "api/unavailable":
      return "The note assistant is busy or can't reach its data right now. Try again in a moment, or add entries by hand.";
    case "api/error":
      return "The note assistant sent something we couldn't understand. You can still add entries by hand.";
    case "app/invalid-draft":
      return "Please fix the entries marked below.";
    case "app/unavailable":
      return "Sign-in isn't available right now. Please try again later.";
    default:
      return "Something went wrong. Please try again.";
  }
}
