package app.careforall.api.logs;

import java.util.List;

/**
 * One proposed log entry.
 *
 * @param personId   the matched child, or null when none (or several) matched; see candidates
 * @param candidates the people an ambiguous name could mean; empty when the match was clear or nothing matched
 * @param minutes    only for naps, 0..600, otherwise null
 */
public record ProposedEntry(String sourceText, String personId, String personName, List<Candidate> candidates,
                            String category, String tone, Integer minutes, String detail) {}
