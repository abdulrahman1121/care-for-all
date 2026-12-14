package app.careforall.api.data;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.google.cloud.Timestamp;
import com.google.cloud.firestore.Firestore;
import com.google.cloud.firestore.FirestoreOptions;
import java.time.Instant;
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

    // ------------------------------------------------------------------ logs and check-ins

    static final Instant NOW = Instant.parse("2026-12-14T12:00:00Z");
    static final Instant FROM = NOW.minusSeconds(42L * 86400);

    static Timestamp ts(Instant i) {
        return Timestamp.ofTimeSecondsAndNanos(i.getEpochSecond(), i.getNano());
    }

    void logDoc(String org, String id, Object personId, Object category, Object tone, Object minutes, Object loggedAt) throws Exception {
        Map<String, Object> data = new HashMap<>();
        data.put("personId", personId);
        data.put("category", category);
        data.put("tone", tone);
        if (minutes != null) data.put("minutes", minutes);
        data.put("loggedAt", loggedAt);
        data.put("detail", "free text that must never be read");
        data.put("source", "typed");
        data.put("authorUid", "u1");
        db.document("organizations/" + org + "/logs/" + id).set(data).get();
    }

    void checkInDoc(String org, String id, Object personId, Object kind, Object at) throws Exception {
        checkInDoc(org, id, personId, kind, at, at);
    }

    void checkInDoc(String org, String id, Object personId, Object kind, Object at, Object clientAt) throws Exception {
        Map<String, Object> data = new HashMap<>();
        data.put("personId", personId);
        data.put("kind", kind);
        data.put("kioskId", "k1");
        data.put("at", at);
        if (clientAt != null) {
            data.put("clientAt", clientAt);
        }
        db.document("organizations/" + org + "/checkins/" + id).set(data).get();
    }

    @Test
    void readsLogsInsideTheWindowNewestFirstWithOnlyTheFieldsItNeeds() throws Exception {
        logDoc("org1", "a", "p1", "meal", "concern", null, ts(NOW.minusSeconds(3600)));
        logDoc("org1", "b", "p1", "nap", "neutral", 45L, ts(NOW.minusSeconds(86400)));
        logDoc("org1", "c", "p2", "mood", "positive", null, ts(NOW.minusSeconds(7200)));

        LogsRead read = reader.readLogs("org1", FROM, NOW);

        assertEquals(List.of("p1:meal", "p2:mood", "p1:nap"), read.events().stream().map(e -> e.personId() + ":" + e.category()).toList()); // newest first
        assertEquals(45, read.events().get(2).minutes());
        assertEquals("concern", read.events().get(0).tone());
        assertEquals(NOW.minusSeconds(3600), read.events().get(0).loggedAt());
        assertEquals(0, read.skipped());
        assertFalse(read.truncated());
    }

    @Test
    void logsOutsideTheWindowAreNotRead() throws Exception {
        logDoc("org1", "old", "p1", "meal", "concern", null, ts(FROM.minusSeconds(1)));
        logDoc("org1", "edge-from", "p1", "meal", "concern", null, ts(FROM));
        logDoc("org1", "edge-to", "p1", "meal", "concern", null, ts(NOW));
        logDoc("org1", "future", "p1", "meal", "concern", null, ts(NOW.plusSeconds(1)));

        assertEquals(List.of(NOW, FROM), reader.readLogs("org1", FROM, NOW).events().stream().map(LogEvent::loggedAt).toList());
    }

    @Test
    void malformedLogsAreSkippedAndCounted() throws Exception {
        Timestamp when = ts(NOW.minusSeconds(60));
        logDoc("org1", "good", "p1", "meal", "concern", null, when);
        logDoc("org1", "no-person", null, "meal", "concern", null, when);
        logDoc("org1", "blank-person", "  ", "meal", "concern", null, when);
        logDoc("org1", "number-person", 7, "meal", "concern", null, when);
        logDoc("org1", "bad-category", "p1", "snack", "concern", null, when);
        logDoc("org1", "category-number", "p1", 5, "concern", null, when);
        logDoc("org1", "bad-tone", "p1", "meal", "worrying", null, when);
        logDoc("org1", "no-tone", "p1", "meal", null, null, when);
        logDoc("org1", "minutes-text", "p1", "nap", "neutral", "45", when);
        logDoc("org1", "minutes-fraction", "p1", "nap", "neutral", 45.5, when);
        logDoc("org1", "minutes-negative", "p1", "nap", "neutral", -1L, when);
        logDoc("org1", "minutes-huge", "p1", "nap", "neutral", 601L, when);

        LogsRead read = reader.readLogs("org1", FROM, NOW);

        assertEquals(1, read.events().size());
        assertEquals("p1", read.events().get(0).personId());
        assertEquals("meal", read.events().get(0).category());
        assertEquals(11, read.skipped());
    }

    @Test
    void validMinutesInDifferentNumberFormsAreAccepted() throws Exception {
        Timestamp when = ts(NOW.minusSeconds(60));
        logDoc("org1", "int", "p1", "nap", "neutral", 45L, when);
        logDoc("org1", "double", "p2", "nap", "neutral", 45.0, ts(NOW.minusSeconds(120)));
        logDoc("org1", "zero", "p3", "nap", "neutral", 0L, ts(NOW.minusSeconds(180)));
        logDoc("org1", "max", "p4", "nap", "neutral", 600L, ts(NOW.minusSeconds(240)));
        LogsRead read = reader.readLogs("org1", FROM, NOW);
        assertEquals(List.of(45, 45, 0, 600), read.events().stream().map(LogEvent::minutes).toList());
        assertEquals(0, read.skipped());
    }

    @Test
    void logsWithAnUnusableTimestampNeverCrashTheRead() throws Exception {
        logDoc("org1", "good", "p1", "meal", "concern", null, ts(NOW.minusSeconds(60)));
        logDoc("org1", "text-time", "p1", "meal", "concern", null, "yesterday");
        logDoc("org1", "number-time", "p1", "meal", "concern", null, 12345L);
        logDoc("org1", "null-time", "p1", "meal", "concern", null, null);
        db.document("organizations/org1/logs/no-time-at-all").set(Map.of("personId", "p1")).get();

        LogsRead read = reader.readLogs("org1", FROM, NOW);

        assertEquals(1, read.events().size()); // a date query cannot find them, and they cannot hurt
    }

    @Test
    void theLogCapKeepsTheNewestAndSaysTruncated() throws Exception {
        for (int i = 0; i < 5; i++) {
            logDoc("org1", "l" + i, "p" + i, "note", "neutral", null, ts(NOW.minusSeconds(100L * (i + 1))));
        }

        LogsRead capped = new FirestoreOrgDataReader(db, 500, 3, 3).readLogs("org1", FROM, NOW);
        assertEquals(List.of("p0", "p1", "p2"), capped.events().stream().map(LogEvent::personId).toList());
        assertTrue(capped.truncated());

        LogsRead exact = new FirestoreOrgDataReader(db, 500, 5, 5).readLogs("org1", FROM, NOW);
        assertEquals(5, exact.events().size());
        assertFalse(exact.truncated());
    }

    @Test
    void anotherOrganizationsLogsAndCheckInsAreNeverRead() throws Exception {
        logDoc("org1", "mine", "p1", "meal", "concern", null, ts(NOW.minusSeconds(60)));
        logDoc("org2", "theirs", "p9", "meal", "concern", null, ts(NOW.minusSeconds(60)));
        checkInDoc("org1", "mine", "p1", "in", ts(NOW.minusSeconds(60)));
        checkInDoc("org2", "theirs", "p9", "in", ts(NOW.minusSeconds(60)));

        assertEquals(List.of("p1"), reader.readLogs("org1", FROM, NOW).events().stream().map(LogEvent::personId).toList());
        assertEquals(List.of("p1"), reader.readCheckIns("org1", FROM, NOW).events().stream().map(CheckInEvent::personId).toList());
    }

    @Test
    void readsCheckInsInTheWindowNewestFirst() throws Exception {
        checkInDoc("org1", "a", "p1", "in", ts(NOW.minusSeconds(3600)));
        checkInDoc("org1", "b", "p1", "out", ts(NOW.minusSeconds(1800)));
        checkInDoc("org1", "old", "p1", "in", ts(FROM.minusSeconds(1)));
        checkInDoc("org1", "future", "p1", "in", ts(NOW.plusSeconds(1)));

        CheckInsRead read = reader.readCheckIns("org1", FROM, NOW);

        assertEquals(List.of("out", "in"), read.events().stream().map(CheckInEvent::kind).toList());
        assertEquals(NOW.minusSeconds(1800), read.events().get(0).at());
        assertEquals(0, read.skipped());
        assertFalse(read.truncated());
    }

    @Test
    void aTapMadeOfflineIsPlacedWhereItHappenedNotWhenItSynced() throws Exception {
        // tapped 3 hours ago on a tablet that was offline, reached the server only a minute ago
        checkInDoc("org1", "late", "p1", "in", ts(NOW.minusSeconds(60)), ts(NOW.minusSeconds(3 * 3600)));

        CheckInsRead read = reader.readCheckIns("org1", FROM, NOW);

        assertEquals(1, read.events().size());
        assertEquals(NOW.minusSeconds(3 * 3600), read.events().get(0).at()); // the tap's own time, not the sync time
    }

    @Test
    void aCheckInWithoutTheDeviceTimeIsSkippedAndCounted() throws Exception {
        checkInDoc("org1", "no-client-time", "p1", "in", ts(NOW.minusSeconds(60)), null);

        CheckInsRead read = reader.readCheckIns("org1", FROM, NOW);

        assertEquals(0, read.events().size());
        assertEquals(1, read.skipped());
    }

    @Test
    void malformedCheckInsAreSkippedAndCounted() throws Exception {
        Timestamp when = ts(NOW.minusSeconds(60));
        checkInDoc("org1", "good", "p1", "in", when);
        checkInDoc("org1", "no-person", null, "in", when);
        checkInDoc("org1", "bad-kind", "p1", "arrived", when);
        checkInDoc("org1", "kind-number", "p1", 1, when);
        checkInDoc("org1", "no-kind", "p1", null, when);
        checkInDoc("org1", "text-time", "p1", "in", "noon"); // not found by a date query at all

        CheckInsRead read = reader.readCheckIns("org1", FROM, NOW);

        assertEquals(1, read.events().size());
        assertEquals(4, read.skipped());
    }

    @Test
    void theCheckInCapKeepsTheNewestAndSaysTruncated() throws Exception {
        for (int i = 0; i < 4; i++) {
            checkInDoc("org1", "c" + i, "p" + i, "in", ts(NOW.minusSeconds(100L * (i + 1))));
        }

        CheckInsRead capped = new FirestoreOrgDataReader(db, 500, 3, 3).readCheckIns("org1", FROM, NOW);

        assertEquals(List.of("p0", "p1", "p2"), capped.events().stream().map(CheckInEvent::personId).toList());
        assertTrue(capped.truncated());
        assertFalse(new FirestoreOrgDataReader(db, 500, 4, 4).readCheckIns("org1", FROM, NOW).truncated());
    }

    @Test
    void whenTheDatabaseCannotBeReachedLogsAndCheckInsAdmitTheyDoNotKnow() {
        Firestore unreachable = FirestoreOptions.newBuilder().setProjectId("demo-backend-test").setEmulatorHost("127.0.0.1:1").build().getService();
        FirestoreOrgDataReader broken = new FirestoreOrgDataReader(unreachable);

        assertThrows(DataUnavailableException.class, () -> broken.readLogs("org1", FROM, NOW));
        assertThrows(DataUnavailableException.class, () -> broken.readCheckIns("org1", FROM, NOW));
    }
}
