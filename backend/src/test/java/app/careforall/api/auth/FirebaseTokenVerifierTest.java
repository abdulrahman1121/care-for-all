package app.careforall.api.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.google.firebase.ErrorCode;
import com.google.firebase.auth.AuthErrorCode;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseAuthException;
import com.google.firebase.auth.FirebaseToken;
import org.junit.jupiter.api.Test;

/** Checks how Firebase's failures are sorted into "bad token" (401) and "could not check" (503), with no network. */
class FirebaseTokenVerifierTest {

    FirebaseAuth auth = mock(FirebaseAuth.class);
    FirebaseTokenVerifier verifier = new FirebaseTokenVerifier(auth);

    FirebaseAuthException failure(AuthErrorCode authCode, ErrorCode code) {
        FirebaseAuthException e = mock(FirebaseAuthException.class);
        when(e.getAuthErrorCode()).thenReturn(authCode);
        when(e.getErrorCode()).thenReturn(code);
        return e;
    }

    @Test
    void aValidTokenGivesItsUid() throws Exception {
        FirebaseToken decoded = mock(FirebaseToken.class);
        when(decoded.getUid()).thenReturn("u1");
        when(auth.verifyIdToken("good")).thenReturn(decoded);

        assertEquals("u1", verifier.verify("good").uid());
    }

    @Test
    void expiredAndInvalidTokensAreBadTokens() throws Exception {
        FirebaseAuthException expired = failure(AuthErrorCode.EXPIRED_ID_TOKEN, ErrorCode.INVALID_ARGUMENT);
        FirebaseAuthException invalid = failure(AuthErrorCode.INVALID_ID_TOKEN, ErrorCode.INVALID_ARGUMENT);
        when(auth.verifyIdToken("old")).thenThrow(expired);
        when(auth.verifyIdToken("bad")).thenThrow(invalid);

        assertThrows(InvalidTokenException.class, () -> verifier.verify("old"));
        assertThrows(InvalidTokenException.class, () -> verifier.verify("bad"));
    }

    @Test
    void aBlankOrMalformedTokenIsABadToken() throws Exception {
        when(auth.verifyIdToken("")).thenThrow(new IllegalArgumentException("ID token must not be null or empty"));

        assertThrows(InvalidTokenException.class, () -> verifier.verify(""));
    }

    @Test
    void notBeingAbleToFetchGooglesKeysIsNotTheTokensFault() throws Exception {
        FirebaseAuthException certs = failure(AuthErrorCode.CERTIFICATE_FETCH_FAILED, ErrorCode.UNKNOWN);
        FirebaseAuthException down = failure(null, ErrorCode.UNAVAILABLE);
        FirebaseAuthException slow = failure(null, ErrorCode.DEADLINE_EXCEEDED);
        when(auth.verifyIdToken("t1")).thenThrow(certs);
        when(auth.verifyIdToken("t2")).thenThrow(down);
        when(auth.verifyIdToken("t3")).thenThrow(slow);

        for (String token : new String[] {"t1", "t2", "t3"}) {
            assertThrows(TokenVerifierUnavailableException.class, () -> verifier.verify(token), token);
        }
    }
}
