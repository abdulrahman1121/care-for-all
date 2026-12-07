package app.careforall.api.firebase;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.Map;
import org.junit.jupiter.api.Test;

class FirebaseConfigTest {

    @Test
    void productionRefusesToStartWithTheAuthEmulatorConfigured() {
        assertThrows(IllegalStateException.class,
                () -> FirebaseConfig.refuseEmulatorsInProd(true, Map.of("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099")));
    }

    @Test
    void productionRefusesToStartWithTheFirestoreEmulatorConfigured() {
        assertThrows(IllegalStateException.class,
                () -> FirebaseConfig.refuseEmulatorsInProd(true, Map.of("FIRESTORE_EMULATOR_HOST", "127.0.0.1:8080")));
    }

    @Test
    void productionIsFineWithNoEmulatorVariablesOrBlankOnes() {
        assertDoesNotThrow(() -> FirebaseConfig.refuseEmulatorsInProd(true, Map.of()));
        assertDoesNotThrow(() -> FirebaseConfig.refuseEmulatorsInProd(true, Map.of("FIRESTORE_EMULATOR_HOST", "  ")));
    }

    @Test
    void localDevelopmentMayUseEmulators() {
        assertDoesNotThrow(() -> FirebaseConfig.refuseEmulatorsInProd(false,
                Map.of("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099", "FIRESTORE_EMULATOR_HOST", "127.0.0.1:8080")));
    }
}
