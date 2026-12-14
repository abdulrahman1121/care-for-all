package app.careforall.api.logs;

import java.util.List;

/** What an interpreter found: the proposed entries and honest warnings about anything it could not decide. */
public record Interpretation(List<ProposedEntry> entries, List<String> warnings) {}
