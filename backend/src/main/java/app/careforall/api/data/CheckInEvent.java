package app.careforall.api.data;

import java.time.Instant;

/** One check-in or check-out, at the moment of the tap as the device recorded it (clientAt; see FirestoreOrgDataReader). */
public record CheckInEvent(String personId, String kind, Instant at) {}
