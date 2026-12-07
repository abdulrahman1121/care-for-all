package app.careforall.api.auth;

import com.google.firebase.ErrorCode;
import com.google.firebase.auth.AuthErrorCode;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseAuthException;
import com.google.firebase.auth.FirebaseToken;
import org.springframework.stereotype.Component;

/**
 * The real verifier: Firebase's Admin SDK checks the signature, expiry, audience and issuer.
 * It does not ask Google whether the token was revoked (that costs a network call per request).
 */
@Component
public class FirebaseTokenVerifier implements TokenVerifier {

    private final FirebaseAuth firebaseAuth;

    public FirebaseTokenVerifier(FirebaseAuth firebaseAuth) {
        this.firebaseAuth = firebaseAuth;
    }

    @Override
    public AuthUser verify(String idToken) throws InvalidTokenException, TokenVerifierUnavailableException {
        try {
            FirebaseToken decoded = firebaseAuth.verifyIdToken(idToken);
            return new AuthUser(decoded.getUid());
        } catch (IllegalArgumentException e) {
            throw new InvalidTokenException("Malformed token"); // blank, or not shaped like a token
        } catch (FirebaseAuthException e) {
            if (e.getAuthErrorCode() == AuthErrorCode.CERTIFICATE_FETCH_FAILED
                    || e.getErrorCode() == ErrorCode.UNAVAILABLE
                    || e.getErrorCode() == ErrorCode.DEADLINE_EXCEEDED) {
                throw new TokenVerifierUnavailableException("Could not verify the token right now", e);
            }
            throw new InvalidTokenException("Token rejected");
        }
    }
}
