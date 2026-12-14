package app.careforall.api.logs;

import java.util.List;

/** @param truncated true when the roster was cut at the per-call cap, so some children could not be matched */
public record ParseResponse(List<ProposedEntry> entries, List<String> warnings, boolean truncated) {}
