package app.careforall.api.data;

import java.util.List;

/** @param truncated the per-call cap was hit; the NEWEST entries are kept @param skipped malformed documents that were ignored */
public record LogsRead(List<LogEvent> events, boolean truncated, int skipped) {}
