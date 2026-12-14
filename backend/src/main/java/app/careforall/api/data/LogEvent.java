package app.careforall.api.data;

import java.time.Instant;

/**
 * One log entry, reduced to what pattern detection needs. The free-text detail is never read.
 * Two entries that are equal in every field are treated as one by the detector (a retried save).
 *
 * @param minutes only for naps, otherwise null
 */
public record LogEvent(String personId, String category, String tone, Integer minutes, Instant loggedAt) {}
