package app.careforall.api.data;

import com.google.cloud.firestore.Firestore;
import com.google.cloud.firestore.Query;
import com.google.cloud.firestore.QueryDocumentSnapshot;
import java.util.ArrayList;
import java.util.List;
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
    static final long TIMEOUT_SECONDS = 5;
    /** Rules allow 50 characters; anything far beyond that was not written by our app. */
    static final int MAX_NAME_LENGTH = 100;

    private final Firestore db;
    private final int peopleCap;

    @Autowired
    public FirestoreOrgDataReader(Firestore db) {
        this(db, PEOPLE_CAP);
    }

    FirestoreOrgDataReader(Firestore db, int peopleCap) {
        this.db = db;
        this.peopleCap = peopleCap;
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
