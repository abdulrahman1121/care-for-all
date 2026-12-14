package app.careforall.api.data;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.google.cloud.firestore.Firestore;
import com.google.cloud.firestore.FirestoreOptions;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/** Runs against the real Firestore emulator (skipped when FIRESTORE_EMULATOR_HOST is not set). */
@EnabledIfEnvironmentVariable(named = "FIRESTORE_EMULATOR_HOST", matches = ".+")
class FirestoreOrgDataReaderEmulatorTest {

    Firestore db;
    FirestoreOrgDataReader reader;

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
        reader = new FirestoreOrgDataReader(db);
    }

    void person(String org, String id, Object first, Object last, Object archived) throws Exception {
        Map<String, Object> data = new HashMap<>();
        data.put("firstName", first);
        data.put("lastName", last);
        data.put("archived", archived);
        data.put("dateOfBirth", "2021-04-05"); // present in real documents; the reader must not expose it
        data.put("contactPhone", "+12069871243");
        db.document("organizations/" + org + "/people/" + id).set(data).get();
    }

    @Test
    void readsNonArchivedPeopleWithOnlyTheFieldsItNeeds() throws Exception {
        person("org1", "p1", "Emma", "Hopper", false);
        person("org1", "p2", " Liam ", "Chen", false);

        PeopleRead read = reader.readPeople("org1");

        assertEquals(2, read.people().size());
        assertEquals(0, read.skipped());
        assertFalse(read.truncated());
        PersonRef emma = read.people().stream().filter(p -> p.id().equals("p1")).findFirst().orElseThrow();
        assertEquals("Emma H.", emma.displayName());
        assertEquals("Liam", read.people().stream().filter(p -> p.id().equals("p2")).findFirst().orElseThrow().firstName()); // trimmed
    }

    @Test
    void archivedPeopleAreLeftOutButAreNotCountedAsJunk() throws Exception {
        person("org1", "p1", "Emma", "Hopper", false);
        person("org1", "p2", "Old", "Child", true);

        PeopleRead read = reader.readPeople("org1");

        assertEquals(List.of("p1"), read.people().stream().map(PersonRef::id).toList());
        assertEquals(0, read.skipped());
    }

    @Test
    void malformedDocumentsAreSkippedAndCountedNeverThrownOn() throws Exception {
        person("org1", "good", "Emma", "Hopper", false);
        person("org1", "no-first", null, "X", false);
        person("org1", "number-first", 42, "X", false);
        person("org1", "blank-first", "   ", "X", false);
        person("org1", "no-last", "Liam", null, false);
        person("org1", "archived-text", "Noah", "Park", "yes");
        person("org1", "no-archived", "Zoe", "Martin", null);
        person("org1", "huge-name", "x".repeat(500), "Y", false);
        db.document("organizations/org1/people/empty").set(Map.of()).get();

        PeopleRead read = reader.readPeople("org1");

        assertEquals(List.of("good"), read.people().stream().map(PersonRef::id).toList());
        assertEquals(8, read.skipped());
    }

    @Test
    void anOrganizationWithNoPeopleGivesAnEmptyList() throws Exception {
        PeopleRead read = reader.readPeople("empty-org");
        assertTrue(read.people().isEmpty());
        assertEquals(0, read.skipped());
        assertFalse(read.truncated());
    }

    @Test
    void anotherOrganizationsPeopleAreNeverRead() throws Exception {
        person("org1", "p1", "Emma", "Hopper", false);
        person("org2", "p9", "Secret", "Child", false);

        assertEquals(List.of("p1"), reader.readPeople("org1").people().stream().map(PersonRef::id).toList());
    }

    @Test
    void hittingTheCapReturnsWhatFitsAndSaysTruncated() throws Exception {
        for (int i = 0; i < 5; i++) {
            person("org1", "p" + i, "Child" + i, "X", false);
        }

        PeopleRead capped = new FirestoreOrgDataReader(db, 3).readPeople("org1");
        assertEquals(3, capped.people().size());
        assertTrue(capped.truncated());

        PeopleRead exact = new FirestoreOrgDataReader(db, 5).readPeople("org1");
        assertEquals(5, exact.people().size());
        assertFalse(exact.truncated(), "exactly at the cap is not truncated");
    }

    @Test
    void whenTheDatabaseCannotBeReachedWeAdmitWeDoNotKnow() {
        Firestore unreachable = FirestoreOptions.newBuilder().setProjectId("demo-backend-test").setEmulatorHost("127.0.0.1:1").build().getService();
        long started = System.currentTimeMillis();

        assertThrows(DataUnavailableException.class, () -> new FirestoreOrgDataReader(unreachable).readPeople("org1"));

        assertTrue(System.currentTimeMillis() - started < 15_000, "should give up within the 5 second limit, not hang");
    }
}
