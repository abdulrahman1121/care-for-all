package app.careforall.api.org;

import com.google.cloud.firestore.DocumentSnapshot;
import com.google.cloud.firestore.Firestore;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;

/**
 * The permission check, in Java. The Admin SDK ignores Firestore's security rules, so THIS is what stops a
 * person from reading an organization they do not belong to: the membership document must exist.
 */
@Component
public class FirestoreOrganizationLookup implements OrganizationLookup {

    private static final Pattern DOCUMENT_ID = Pattern.compile("[A-Za-z0-9_-]{1,128}");
    private static final Set<String> CARE_TYPES = Set.of("childcare", "senior-care", "disability-support");
    private static final long TIMEOUT_SECONDS = 5;

    private final Firestore db;

    public FirestoreOrganizationLookup(Firestore db) {
        this.db = db;
    }

    @Override
    public LookupResult findFor(String uid) throws LookupUnavailableException {
        DocumentSnapshot user = read("users/" + uid);
        Object orgId = user.get("orgId");
        if (!(orgId instanceof String id)) {
            return new LookupResult.NoOrganization();
        }
        // The id becomes part of a path, so never trust it: a "/" or an empty string would change which document we read.
        if (!DOCUMENT_ID.matcher(id).matches()) {
            return new LookupResult.NotAMember();
        }

        DocumentSnapshot member = read("organizations/" + id + "/members/" + uid);
        if (!member.exists() || !(member.get("role") instanceof String role)) {
            return new LookupResult.NotAMember();
        }

        DocumentSnapshot org = read("organizations/" + id);
        if (!org.exists() || !(org.get("name") instanceof String name) || !(org.get("type") instanceof String type) || !CARE_TYPES.contains(type)) {
            return new LookupResult.NotAMember();
        }
        List<String> modules = org.get("modules") instanceof List<?> list
                ? list.stream().filter(String.class::isInstance).map(String.class::cast).distinct().toList()
                : List.of();
        return new LookupResult.Found(new OrganizationView(id, name, type, modules, role));
    }

    private DocumentSnapshot read(String path) throws LookupUnavailableException {
        try {
            return db.document(path).get().get(TIMEOUT_SECONDS, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new LookupUnavailableException("Interrupted while reading " + path, e);
        } catch (ExecutionException | TimeoutException e) {
            throw new LookupUnavailableException("Could not read " + path, e);
        }
    }
}
