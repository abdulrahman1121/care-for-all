package app.careforall.api.data;

/**
 * Reads an organization's data. The organization id must come from the permission lookup, never from the request.
 * Every document is treated as untrusted: malformed ones are skipped and counted, never thrown on.
 */
public interface OrgDataReader {

    /** Non-archived people (at most 500 per call). */
    PeopleRead readPeople(String orgId) throws DataUnavailableException;
}
