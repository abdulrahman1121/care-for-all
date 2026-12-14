package app.careforall.api.data;

import java.util.List;

/** @param truncated the per-call cap was hit; the NEWEST check-ins are kept @param skipped malformed documents that were ignored */
public record CheckInsRead(List<CheckInEvent> events, boolean truncated, int skipped) {}
