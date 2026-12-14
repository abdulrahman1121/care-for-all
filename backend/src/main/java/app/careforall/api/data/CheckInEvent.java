package app.careforall.api.data;

import java.time.Instant;

/** One check-in or check-out at the trusted server time (the tablet's own clock reading is never read). */
public record CheckInEvent(String personId, String kind, Instant at) {}
