package app.careforall.api.auth;

/** Turns a Firebase ID token into the caller's identity. An interface so tests can use a stand-in instead of Firebase. */
public interface TokenVerifier {
    AuthUser verify(String idToken) throws InvalidTokenException, TokenVerifierUnavailableException;
}
