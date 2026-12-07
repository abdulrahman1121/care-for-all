package app.careforall.api.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.google.auth.oauth2.AccessToken;
import com.google.auth.oauth2.GoogleCredentials;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.auth.FirebaseAuth;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Date;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * Runs against the real Auth emulator (skipped when FIREBASE_AUTH_EMULATOR_HOST is not set).
 * LIMIT: the emulator deliberately skips signature checks, so this proves the wiring and the error mapping,
 * NOT that forged signatures are rejected. That job belongs to Google's library and needs the real project.
 */
@EnabledIfEnvironmentVariable(named = "FIREBASE_AUTH_EMULATOR_HOST", matches = ".+")
class FirebaseTokenVerifierEmulatorTest {

    static FirebaseTokenVerifier verifier;

    @BeforeAll
    static void start() {
        FirebaseApp app = FirebaseApp.initializeApp(FirebaseOptions.builder()
                .setProjectId("demo-backend-test")
                .setCredentials(GoogleCredentials.create(new AccessToken("owner", new Date(Long.MAX_VALUE))))
                .build(), "verifier-test");
        verifier = new FirebaseTokenVerifier(FirebaseAuth.getInstance(app));
    }

    /** Signs a throwaway user up in the emulator and returns the token the real app would send. */
    static String[] signUp(String email) throws Exception {
        String host = System.getenv("FIREBASE_AUTH_EMULATOR_HOST");
        HttpRequest request = HttpRequest.newBuilder(URI.create("http://" + host + "/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake"))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("{\"email\":\"" + email + "\",\"password\":\"test-pass-123\",\"returnSecureToken\":true}"))
                .build();
        var body = new ObjectMapper().readTree(HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString()).body());
        return new String[] {body.get("localId").asText(), body.get("idToken").asText()};
    }

    @Test
    void aRealTokenFromTheAuthEmulatorGivesTheRightUid() throws Exception {
        String[] user = signUp("verifier1@example.test");

        assertEquals(user[0], verifier.verify(user[1]).uid());
    }

    @Test
    void garbageIsRejected() {
        for (String junk : new String[] {"garbage", "a.b.c", "", "   ", "eyJhbGciOiJub25lIn0.e30."}) {
            assertThrows(InvalidTokenException.class, () -> verifier.verify(junk), "token: '" + junk + "'");
        }
    }
}
