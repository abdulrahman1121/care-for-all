package app.careforall.api.firebase;

import app.careforall.api.config.AppProperties;
import com.google.auth.oauth2.AccessToken;
import com.google.auth.oauth2.GoogleCredentials;
import com.google.cloud.firestore.Firestore;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.cloud.FirestoreClient;
import java.io.IOException;
import java.util.Date;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Starts the Firebase Admin SDK once, and hands out the two parts we use: Auth and Firestore. */
@Configuration
public class FirebaseConfig {

    static final List<String> EMULATOR_VARIABLES = List.of("FIREBASE_AUTH_EMULATOR_HOST", "FIRESTORE_EMULATOR_HOST");

    /*
      DANGER: with FIREBASE_AUTH_EMULATOR_HOST set, the SDK accepts UNSIGNED tokens, so anyone could forge a login.
      In production that must never happen, so we refuse to start instead of running unsafely.
    */
    static void refuseEmulatorsInProd(boolean prod, Map<String, String> environment) {
        if (!prod) return;
        for (String name : EMULATOR_VARIABLES) {
            String value = environment.get(name);
            if (value != null && !value.isBlank()) {
                throw new IllegalStateException(name + " is set while careforall.environment=prod; refusing to start");
            }
        }
    }

    @Bean
    FirebaseApp firebaseApp(AppProperties props) throws IOException {
        String projectId = props.firebase().projectId();
        if (projectId == null || projectId.isBlank()) {
            throw new IllegalStateException("Set FIREBASE_PROJECT_ID (the Firebase project this API serves)");
        }
        refuseEmulatorsInProd(props.isProd(), System.getenv());

        boolean emulator = System.getenv("FIRESTORE_EMULATOR_HOST") != null || System.getenv("FIREBASE_AUTH_EMULATOR_HOST") != null;
        GoogleCredentials credentials = emulator
                ? GoogleCredentials.create(new AccessToken("owner", new Date(Long.MAX_VALUE))) // the emulators ignore credentials
                : GoogleCredentials.getApplicationDefault(); // production: the service account key (never in git)
        return FirebaseApp.initializeApp(FirebaseOptions.builder().setProjectId(projectId).setCredentials(credentials).build());
    }

    @Bean
    FirebaseAuth firebaseAuth(FirebaseApp app) {
        return FirebaseAuth.getInstance(app);
    }

    @Bean
    Firestore firestore(FirebaseApp app) {
        return FirestoreClient.getFirestore(app);
    }
}
