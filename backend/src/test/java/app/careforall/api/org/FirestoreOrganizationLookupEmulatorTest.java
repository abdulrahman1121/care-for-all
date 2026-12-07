package app.careforall.api.org;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.google.cloud.firestore.Firestore;
import com.google.cloud.firestore.FirestoreOptions;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/** Runs against the real Firestore emulator (skipped when FIRESTORE_EMULATOR_HOST is not set). */
@EnabledIfEnvironmentVariable(named = "FIRESTORE_EMULATOR_HOST", matches = ".+")
class FirestoreOrganizationLookupEmulatorTest {

    Firestore db;
    FirestoreOrganizationLookup lookup;

    @BeforeEach
    void connectAndCleanUp() throws Exception {
        db = FirestoreOptions.newBuilder().setProjectId("demo-backend-test").setEmulatorHost(System.getenv("FIRESTORE_EMULATOR_HOST")).build().getService();
        for (var collection : db.listCollections()) {
            for (var doc : collection.listDocuments()) {
                for (var sub : doc.listCollections()) {
                    for (var d : sub.listDocuments()) d.delete().get();
                }
                doc.delete().get();
            }
        }
        lookup = new FirestoreOrganizationLookup(db);
    }

    void seed(String path, Map<String, Object> data) throws Exception {
        db.document(path).set(data).get();
    }

    void seedOrganization(String orgId, String uid, String role) throws Exception {
        seed("organizations/" + orgId, Map.of("name", "Maple Court", "type", "senior-care", "modules", List.of("overview", "people", "overview", 7), "ownerUid", uid));
        seed("organizations/" + orgId + "/members/" + uid, Map.of("role", role));
        seed("users/" + uid, Map.of("orgId", orgId));
    }

    @Test
    void aMemberGetsTheirOrganization() throws Exception {
        seedOrganization("org1", "u1", "owner");

        var found = assertInstanceOf(LookupResult.Found.class, lookup.findFor("u1"));
        assertEquals("Maple Court", found.organization().name());
        assertEquals("senior-care", found.organization().type());
        assertEquals("owner", found.organization().role());
        assertEquals(List.of("overview", "people"), found.organization().modules()); // duplicates and non-text entries dropped
    }

    @Test
    void aPersonWithNoProfileHasNoOrganization() throws Exception {
        assertInstanceOf(LookupResult.NoOrganization.class, lookup.findFor("nobody"));
    }

    @Test
    void aProfileWithoutAnOrgIdHasNoOrganization() throws Exception {
        seed("users/u1", Map.of("orgName", "Old Daycare"));
        assertInstanceOf(LookupResult.NoOrganization.class, lookup.findFor("u1"));
    }

    @Test
    void pointingYourProfileAtSomeoneElsesOrganizationGivesYouNothing() throws Exception {
        seedOrganization("org1", "owner-1", "owner");
        seed("users/intruder", Map.of("orgId", "org1")); // no membership document for the intruder

        assertInstanceOf(LookupResult.NotAMember.class, lookup.findFor("intruder"));
    }

    @Test
    void anOrgIdThatCouldChangeThePathIsRefusedWithoutReadingAnything() throws Exception {
        seedOrganization("org1", "owner-1", "owner");
        for (String evil : List.of("org1/members/owner-1", "../organizations/org1", "", "a b", "x".repeat(200))) {
            seed("users/u1", Map.of("orgId", evil));
            assertInstanceOf(LookupResult.NotAMember.class, lookup.findFor("u1"), "orgId: " + evil);
        }
    }

    @Test
    void anOrganizationWithAnUnknownCareTypeIsNotTrusted() throws Exception {
        seedOrganization("org1", "u1", "owner");
        seed("organizations/org1", Map.of("name", "X", "type", "bank", "modules", List.of("overview")));
        assertInstanceOf(LookupResult.NotAMember.class, lookup.findFor("u1"));
    }

    @Test
    void aMembershipWithoutAnOrganizationDocumentIsNotTrusted() throws Exception {
        seed("organizations/ghost/members/u1", Map.of("role", "owner"));
        seed("users/u1", Map.of("orgId", "ghost"));
        assertInstanceOf(LookupResult.NotAMember.class, lookup.findFor("u1"));
    }

    @Test
    void whenTheDatabaseCannotBeReachedWeAdmitWeDoNotKnow() {
        Firestore unreachable = FirestoreOptions.newBuilder().setProjectId("demo-backend-test").setEmulatorHost("127.0.0.1:1").build().getService();
        long started = System.currentTimeMillis();

        assertThrows(LookupUnavailableException.class, () -> new FirestoreOrganizationLookup(unreachable).findFor("u1"));

        assertTrue(System.currentTimeMillis() - started < 15_000, "should give up within the 5 second limit, not hang");
    }
}
