package app.careforall.api.web;

import app.careforall.api.auth.AuthUser;
import app.careforall.api.data.CheckInsRead;
import app.careforall.api.data.DataUnavailableException;
import app.careforall.api.data.LogsRead;
import app.careforall.api.data.OrgDataReader;
import app.careforall.api.data.PeopleRead;
import app.careforall.api.insights.Detection;
import app.careforall.api.insights.InsightsResponse;
import app.careforall.api.insights.PatternDetector;
import app.careforall.api.org.LookupUnavailableException;
import java.time.Clock;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class InsightsController {

    /** How far back we read: the detector needs 35 days of calendar days; the extra week covers time zones and daylight saving. */
    static final int READ_DAYS = 42;
    static final int MAX_TZ_LENGTH = 64;

    private final MemberResolver members;
    private final OrgDataReader reader;
    private final PatternDetector detector;
    private final Clock clock;

    public InsightsController(MemberResolver members, OrgDataReader reader, PatternDetector detector, Clock clock) {
        this.members = members;
        this.reader = reader;
        this.detector = detector;
        this.clock = clock;
    }

    /**
     * Observations about each non-archived person, from the organization's own logs and check-ins.
     * Order: who you are (401), your organization (404/403), the input (400), then the data (503).
     */
    @GetMapping("/api/insights")
    public InsightsResponse insights(@AuthenticationPrincipal AuthUser user, @RequestParam(name = "tz", required = false) String tz)
            throws LookupUnavailableException, DataUnavailableException {
        String orgId = members.orgIdFor(user.uid());
        ZoneId zone = parseZone(tz);

        Instant now = clock.instant();
        Instant from = now.minus(READ_DAYS, ChronoUnit.DAYS);
        PeopleRead people = reader.readPeople(orgId);
        LogsRead logs = reader.readLogs(orgId, from, now);
        CheckInsRead checkIns = reader.readCheckIns(orgId, from, now);

        Detection result = detector.detect(now, zone, people.people(), logs.events(), checkIns.events());
        return new InsightsResponse(now.toString(), zone.getId(), InsightsResponse.DISCLAIMER,
                new InsightsResponse.Coverage(result.peopleConsidered(), result.peopleWithEnoughHistory()),
                people.truncated() || logs.truncated() || checkIns.truncated(),
                people.skipped() + logs.skipped() + checkIns.skipped() + result.skippedEvents(),
                result.observations());
    }

    /** Only real region names ("America/Los_Angeles", "UTC"): no offsets, no odd strings. A missing parameter means UTC. */
    static ZoneId parseZone(String tz) {
        if (tz == null) {
            return ZoneId.of("UTC");
        }
        if (tz.isEmpty() || tz.length() > MAX_TZ_LENGTH || !ZoneId.getAvailableZoneIds().contains(tz)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "bad_request");
        }
        try {
            return ZoneId.of(tz);
        } catch (DateTimeException e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "bad_request");
        }
    }
}
