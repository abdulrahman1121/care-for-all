package app.careforall.api.data;

import java.time.Instant;

/**
 * Reads an organization's data. The organization id must come from the permission lookup, never from the request.
 * Every document is treated as untrusted: malformed ones are skipped and counted, never thrown on.
 */
public interface OrgDataReader {

    /** Non-archived people (at most 500 per call). */
    PeopleRead readPeople(String orgId) throws DataUnavailableException;

    /** Log entries whose "loggedAt" is in [from, to], newest first, at most 5000 per call. */
    LogsRead readLogs(String orgId, Instant from, Instant to) throws DataUnavailableException;

    /** Check-ins whose server time "at" is in [from, to], newest first, at most 5000 per call. */
    CheckInsRead readCheckIns(String orgId, Instant from, Instant to) throws DataUnavailableException;
}
