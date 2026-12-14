package app.careforall.api.data;

import com.google.cloud.Timestamp;
import com.google.cloud.firestore.Firestore;
import com.google.cloud.firestore.Query;
import com.google.cloud.firestore.QueryDocumentSnapshot;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * The Admin SDK ignores Firestore security rules, so the caller (a controller) must already have proven membership
 * through OrganizationLookup and pass in the id it returned. This class only reads, and only the fields it needs.
 */
@Component
public class FirestoreOrgDataReader implements OrgDataReader {

    private static final Logger log = LoggerFactory.getLogger(FirestoreOrgDataReader.class);

    public static final int PEOPLE_CAP = 500;
    public static final int LOGS_CAP = 5000;
    public static final int CHECKINS_CAP = 5000;
    static final Set<String> CATEGORIES = Set.of("meal", "nap", "mood", "activity", "health", "incident", "note");
    static final Set<String> TONES = Set.of("positive", "neutral", "concern");
    static final Set<String> KINDS = Set.of("in", "out");
    static final int MAX_NAP_MINUTES = 600;
    static final long TIMEOUT_SECONDS = 5;
    /** Rules allow 50 characters; anything far beyond that was not written by our app. */
    static final int MAX_NAME_LENGTH = 100;

    private final Firestore db;
    private final int peopleCap;
    private final int logsCap;
    private final int checkInsCap;

    @Autowired
    public FirestoreOrgDataReader(Firestore db) {
        this(db, PEOPLE_CAP, LOGS_CAP, CHECKINS_CAP);
    }

    FirestoreOrgDataReader(Firestore db, int peopleCap) {
        this(db, peopleCap, LOGS_CAP, CHECKINS_CAP);
    }

    FirestoreOrgDataReader(Firestore db, int peopleCap, int logsCap, int checkInsCap) {
        this.db = db;
        this.peopleCap = peopleCap;
        this.logsCap = logsCap;
        this.checkInsCap = checkInsCap;
    }

    @Override
    public PeopleRead readPeople(String orgId) throws DataUnavailableException {
        // limit(cap + 1): the one extra document tells us the cap was hit without reading everything.
        List<QueryDocumentSnapshot> docs = fetch(db.collection("organizations").document(orgId).collection("people").limit(peopleCap + 1));
        boolean truncated = docs.size() > peopleCap;
        List<PersonRef> people = new ArrayList<>();
        int skipped = 0;
        for (QueryDocumentSnapshot doc : docs.subList(0, Math.min(docs.size(), peopleCap))) {
            Object first = doc.get("firstName");
            Object last = doc.get("lastName");
            Object archived = doc.get("archived");
            if (!(first instanceof String f) || !(last instanceof String l) || !(archived instanceof Boolean a)
                    || f.isBlank() || f.length() > MAX_NAME_LENGTH || l.length() > MAX_NAME_LENGTH) {
                skipped++;
                continue;
            }
            if (!a) {
                people.add(new PersonRef(doc.getId(), f.strip(), l.strip()));
            }
        }
        if (skipped > 0 || truncated) {
            log.warn("people read: {} malformed documents skipped, truncated={}", skipped, truncated); // counts only, never names
        }
        return new PeopleRead(List.copyOf(people), truncated, skipped);
    }

    @Override
    public LogsRead readLogs(String orgId, Instant from, Instant to) throws DataUnavailableException {
        List<QueryDocumentSnapshot> docs = fetch(db.collection("organizations").document(orgId).collection("logs")
                .whereGreaterThanOrEqualTo("loggedAt", toTimestamp(from))
                .whereLessThanOrEqualTo("loggedAt", toTimestamp(to))
                .orderBy("loggedAt", Query.Direction.DESCENDING) // if the cap is hit, the newest entries (the ones that matter) are kept
                .select("personId", "category", "tone", "minutes", "loggedAt") // never the free-text detail
                .limit(logsCap + 1));
        boolean truncated = docs.size() > logsCap;
        List<LogEvent> events = new ArrayList<>();
        int skipped = 0;
        for (QueryDocumentSnapshot doc : docs.subList(0, Math.min(docs.size(), logsCap))) {
            LogEvent event = parseLog(doc);
            if (event == null) {
                skipped++;
            } else {
                events.add(event);
            }
        }
        reportCounts("logs", skipped, truncated);
        return new LogsRead(List.copyOf(events), truncated, skipped);
    }

    @Override
    public CheckInsRead readCheckIns(String orgId, Instant from, Instant to) throws DataUnavailableException {
        List<QueryDocumentSnapshot> docs = fetch(db.collection("organizations").document(orgId).collection("checkins")
                .whereGreaterThanOrEqualTo("at", toTimestamp(from))
                .whereLessThanOrEqualTo("at", toTimestamp(to))
                .orderBy("at", Query.Direction.DESCENDING)
                .select("personId", "kind", "clientAt")
                .limit(checkInsCap + 1));
        boolean truncated = docs.size() > checkInsCap;
        List<CheckInEvent> events = new ArrayList<>();
        int skipped = 0;
        for (QueryDocumentSnapshot doc : docs.subList(0, Math.min(docs.size(), checkInsCap))) {
            Object personId = doc.get("personId");
            Object kind = doc.get("kind");
            // The moment of the tap as the device recorded it. The browser decides "which day" and the order with this same
            // field (a tap made offline only gets its server time when it syncs), and the rules keep it within 14 days
            // behind and 5 minutes ahead of the server time. The window above is still chosen by the server time.
            Object tapped = doc.get("clientAt");
            if (!(personId instanceof String p) || p.isBlank() || !(kind instanceof String k) || !KINDS.contains(k) || !(tapped instanceof Timestamp t)) {
                skipped++;
            } else {
                events.add(new CheckInEvent(p, k, t.toDate().toInstant()));
            }
        }
        reportCounts("checkins", skipped, truncated);
        return new CheckInsRead(List.copyOf(events), truncated, skipped);
    }

    /** A log entry, or null when any field we rely on is missing or the wrong type. Documents are untrusted. */
    private static LogEvent parseLog(QueryDocumentSnapshot doc) {
        Object personId = doc.get("personId");
        Object category = doc.get("category");
        Object tone = doc.get("tone");
        Object loggedAt = doc.get("loggedAt");
        Object minutes = doc.get("minutes");
        if (!(personId instanceof String p) || p.isBlank() || !(category instanceof String c) || !CATEGORIES.contains(c)
                || !(tone instanceof String t) || !TONES.contains(t) || !(loggedAt instanceof Timestamp when)) {
            return null;
        }
        Integer mins = null;
        if (minutes != null) { // optional, but if present it must be a whole number of minutes in range
            if (!(minutes instanceof Number n) || n.doubleValue() != Math.rint(n.doubleValue()) || n.doubleValue() < 0 || n.doubleValue() > MAX_NAP_MINUTES) {
                return null;
            }
            mins = n.intValue();
        }
        return new LogEvent(p, c, t, mins, when.toDate().toInstant());
    }

    private static Timestamp toTimestamp(Instant instant) {
        return Timestamp.ofTimeSecondsAndNanos(instant.getEpochSecond(), instant.getNano());
    }

    private static void reportCounts(String what, int skipped, boolean truncated) {
        if (skipped > 0 || truncated) {
            log.warn("{} read: {} malformed documents skipped, truncated={}", what, skipped, truncated); // counts only, never content
        }
    }

    private List<QueryDocumentSnapshot> fetch(Query query) throws DataUnavailableException {
        try {
            return query.get().get(TIMEOUT_SECONDS, TimeUnit.SECONDS).getDocuments();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new DataUnavailableException("Interrupted while reading", e);
        } catch (ExecutionException | TimeoutException | RuntimeException e) {
            throw new DataUnavailableException("Could not read", e);
        }
    }
}
