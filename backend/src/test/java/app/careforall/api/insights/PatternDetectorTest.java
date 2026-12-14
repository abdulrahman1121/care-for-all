package app.careforall.api.insights;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import app.careforall.api.data.CheckInEvent;
import app.careforall.api.data.LogEvent;
import app.careforall.api.data.PersonRef;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import org.junit.jupiter.api.Test;

/**
 * Pure unit tests with synthetic data. "now" is Monday 2026-12-14 12:00 UTC. In UTC that makes the recent window
 * Dec 8 to Dec 14 (daysAgo 0..6) and the baseline Nov 10 to Dec 7 (daysAgo 7..34).
 */
class PatternDetectorTest {

    static final Instant NOW = Instant.parse("2026-12-14T12:00:00Z");
    static final ZoneId UTC = ZoneId.of("UTC");
    static final PersonRef EMMA = new PersonRef("p1", "Emma", "Hopper");
    static final PersonRef LIAM = new PersonRef("p2", "Liam", "Chen");

    final PatternDetector detector = new PatternDetector(PatternConfig.defaults());

    // ------------------------------------------------------------------ builders

    static Instant ago(ZoneId zone, Instant now, int daysAgo, int hour, int minute) {
        LocalDate today = now.atZone(zone).toLocalDate();
        return ZonedDateTime.of(today.minusDays(daysAgo), java.time.LocalTime.of(hour, minute), zone).toInstant();
    }

    static Instant ago(int daysAgo, int hour) {
        return ago(UTC, NOW, daysAgo, hour, 0);
    }

    static LogEvent log(String person, String category, String tone, Integer minutes, Instant when) {
        return new LogEvent(person, category, tone, minutes, when);
    }

    /** Neutral notes on `days` distinct baseline days (daysAgo 7, 8, ...). */
    static List<LogEvent> history(String person, int days) {
        List<LogEvent> list = new ArrayList<>();
        for (int i = 0; i < days; i++) {
            list.add(log(person, "note", "neutral", null, ago(7 + i, 8)));
        }
        return list;
    }

    /** `count` concern logs in the baseline, placed on days that already have history (so history size is unchanged). */
    static List<LogEvent> baselineConcerns(String person, int count, int historyDays) {
        List<LogEvent> list = new ArrayList<>();
        for (int j = 0; j < count; j++) {
            list.add(log(person, "meal", "concern", null, ago(7 + (j % historyDays), 10 + j / historyDays)));
        }
        return list;
    }

    static List<LogEvent> recentConcerns(String person, List<String> categories) {
        List<LogEvent> list = new ArrayList<>();
        for (int j = 0; j < categories.size(); j++) {
            list.add(log(person, categories.get(j), "concern", null, ago(j % 7, 9 + j / 7)));
        }
        return list;
    }

    static List<String> cats(int meals, int moods) {
        List<String> c = new ArrayList<>();
        for (int i = 0; i < meals; i++) c.add("meal");
        for (int i = 0; i < moods; i++) c.add("mood");
        return c;
    }

    static List<LogEvent> concat(List<LogEvent>... lists) {
        List<LogEvent> all = new ArrayList<>();
        for (List<LogEvent> l : lists) all.addAll(l);
        return all;
    }

    /** Concern scenario: 5 days of baseline history, B baseline concerns, R recent concerns. */
    List<Observation> concernRun(int recent, int baseline) {
        return detector.detect(NOW, UTC, List.of(EMMA), concat(history("p1", 5), baselineConcerns("p1", baseline, 5), recentConcerns("p1", cats(recent, 0))), List.of())
                .observations();
    }

    /** 15 naps, one per day ago 0..14 (newest first in `minutes`): the first 5 values are the recent naps. */
    static List<LogEvent> naps(String person, List<Integer> newestFirst) {
        List<LogEvent> list = new ArrayList<>();
        for (int i = 0; i < newestFirst.size(); i++) {
            list.add(log(person, "nap", "neutral", newestFirst.get(i), ago(i, 8)));
        }
        return list;
    }

    static List<Integer> napPattern(int recentMinutes, int earlierMinutes) {
        List<Integer> m = new ArrayList<>();
        for (int i = 0; i < 5; i++) m.add(recentMinutes);
        for (int i = 0; i < 10; i++) m.add(earlierMinutes);
        return m;
    }

    List<Observation> napRun(int recentMinutes, int earlierMinutes) {
        return detector.detect(NOW, UTC, List.of(EMMA), naps("p1", napPattern(recentMinutes, earlierMinutes)), List.of()).observations();
    }

    static CheckInEvent in(String person, Instant when) {
        return new CheckInEvent(person, "in", when);
    }

    /** One "in" check-in on each of the given daysAgo values. */
    static List<CheckInEvent> checkInsOn(String person, List<Integer> daysAgo) {
        List<CheckInEvent> list = new ArrayList<>();
        for (int d : daysAgo) list.add(in(person, ago(d, 8)));
        return list;
    }

    static List<Integer> range(int fromInclusive, int count) {
        List<Integer> r = new ArrayList<>();
        for (int i = 0; i < count; i++) r.add(fromInclusive + i);
        return r;
    }

    /** `baselineDays` check-in days in the baseline and `recentDays` in the recent window. */
    List<Observation> attendanceRun(int baselineDays, int recentDays) {
        List<CheckInEvent> events = new ArrayList<>(checkInsOn("p1", range(7, baselineDays)));
        events.addAll(checkInsOn("p1", range(0, recentDays)));
        return detector.detect(NOW, UTC, List.of(EMMA), List.of(), events).observations();
    }

    // ------------------------------------------------------------------ rule 1: concern_increase

    @Test
    void concernIncreaseFiresAndExplainsItselfInPlainEnglish() {
        List<LogEvent> logs = concat(history("p1", 5), baselineConcerns("p1", 4, 5), recentConcerns("p1", cats(3, 1)));

        Detection d = detector.detect(NOW, UTC, List.of(EMMA), logs, List.of());

        assertEquals(1, d.observations().size());
        Observation o = d.observations().get(0);
        assertEquals("p1", o.personId());
        assertEquals("Emma H.", o.personName());
        assertEquals("concern_increase", o.kind());
        assertEquals("4 concerning notes in the last 7 days (3 about meals, 1 about mood), compared with about 1 a week over the 4 weeks before. "
                + "This is an observation, not a conclusion.", o.detail());
        assertEquals(4, o.evidence().get("recentConcernCount"));
        assertEquals(Map.of("meal", 3, "mood", 1), o.evidence().get("recentConcernByCategory"));
        assertEquals(4, o.evidence().get("baselineConcernCount"));
        assertEquals(1.0, o.evidence().get("baselineWeeklyAverage"));
        assertEquals(5, o.evidence().get("baselineDaysWithLogs"));
        assertEquals("2026-12-08T00:00:00Z", o.windowStart());
        assertEquals("2026-12-14T12:00:00Z", o.windowEnd());
    }

    @Test
    void concernIncreaseAtExactlyTheRatioFiresAndJustBelowDoesNot() {
        // 6 earlier concerns = 1.5 a week; twice that is exactly 3.0, and 3 recent is exactly 3.
        assertEquals(1, concernRun(3, 6).size());
        // 7 earlier = 1.75 a week; twice that is 3.5, so 3 recent is not enough but 4 is.
        assertEquals(0, concernRun(3, 7).size());
        assertEquals(1, concernRun(4, 7).size());
    }

    @Test
    void concernIncreaseNeedsAtLeastThreeRecentNotes() {
        assertEquals(0, concernRun(2, 0).size());
        assertEquals(1, concernRun(3, 0).size()); // exactly at the minimum
    }

    @Test
    void aQuietHistoryStillNeedsARealJump() {
        // With a stricter config (min 1, ratio 4) one recent note against NO earlier ones is compared with a floor of 0.5 a week: 1 < 4 * 0.5.
        PatternConfig strict = new PatternConfig(7, 28, 1, 4.0, 0.5, 5, 5, 10, 15, 30, 15, 2, 3.0, 8);
        List<LogEvent> logs = concat(history("p1", 5), recentConcerns("p1", cats(1, 0)));
        assertEquals(0, new PatternDetector(strict).detect(NOW, UTC, List.of(EMMA), logs, List.of()).observations().size());
        // 2 recent notes reaches the floor-based bar (4 * 0.5 = 2) exactly.
        List<LogEvent> two = concat(history("p1", 5), recentConcerns("p1", cats(2, 0)));
        assertEquals(1, new PatternDetector(strict).detect(NOW, UTC, List.of(EMMA), two, List.of()).observations().size());
    }

    @Test
    void concernIncreaseStaysSilentWithoutEnoughHistoryDays() {
        List<LogEvent> four = concat(history("p1", 4), recentConcerns("p1", cats(5, 0)));
        Detection d4 = detector.detect(NOW, UTC, List.of(EMMA), four, List.of());
        assertTrue(d4.observations().isEmpty());
        assertEquals(0, d4.peopleWithEnoughHistory());

        List<LogEvent> five = concat(history("p1", 5), recentConcerns("p1", cats(5, 0)));
        Detection d5 = detector.detect(NOW, UTC, List.of(EMMA), five, List.of());
        assertEquals(1, d5.observations().size()); // exactly 5 distinct days is enough
        assertEquals(1, d5.peopleWithEnoughHistory());
    }

    @Test
    void historyDaysAreDistinctDaysNotNumberOfLogs() {
        List<LogEvent> logs = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            logs.add(log("p1", "note", "neutral", null, ago(10, 0).plusSeconds(60L * i))); // 20 logs, all on ONE day
        }
        logs.addAll(recentConcerns("p1", cats(5, 0)));
        assertTrue(detector.detect(NOW, UTC, List.of(EMMA), logs, List.of()).observations().isEmpty());
    }

    @Test
    void onlyConcernLogsAreCounted() {
        List<LogEvent> logs = new ArrayList<>(history("p1", 5));
        for (int j = 0; j < 6; j++) {
            logs.add(log("p1", "meal", j % 2 == 0 ? "positive" : "neutral", null, ago(j % 7, 9)));
        }
        assertTrue(detector.detect(NOW, UTC, List.of(EMMA), logs, List.of()).observations().isEmpty());
    }

    @Test
    void theRecentWindowStartsAtTheStartOfTheLocalDaySixDaysAgo() {
        List<LogEvent> logs = new ArrayList<>(history("p1", 5));
        logs.add(log("p1", "meal", "concern", null, Instant.parse("2026-12-08T00:00:00Z"))); // first instant of the recent window
        logs.add(log("p1", "meal", "concern", null, Instant.parse("2026-12-10T10:00:00Z")));
        logs.add(log("p1", "meal", "concern", null, Instant.parse("2026-12-14T11:59:59Z")));
        assertEquals(1, detector.detect(NOW, UTC, List.of(EMMA), logs, List.of()).observations().size()); // 3 recent

        logs.set(logs.size() - 3, log("p1", "meal", "concern", null, Instant.parse("2026-12-07T23:59:59Z"))); // one second before: baseline, not recent
        assertTrue(detector.detect(NOW, UTC, List.of(EMMA), logs, List.of()).observations().isEmpty()); // only 2 recent
    }

    @Test
    void futureDatedEntriesAreIgnored() {
        List<LogEvent> logs = concat(history("p1", 5), recentConcerns("p1", cats(2, 0)));
        logs.add(log("p1", "meal", "concern", null, NOW.plusSeconds(1)));
        logs.add(log("p1", "meal", "concern", null, NOW.plusSeconds(86400 * 3)));
        assertTrue(detector.detect(NOW, UTC, List.of(EMMA), logs, List.of()).observations().isEmpty());

        logs.add(log("p1", "meal", "concern", null, NOW)); // exactly now counts
        assertEquals(1, detector.detect(NOW, UTC, List.of(EMMA), logs, List.of()).observations().size());
    }

    @Test
    void identicalEntriesAreCountedOnce() {
        LogEvent one = log("p1", "meal", "concern", null, ago(1, 9));
        List<LogEvent> logs = concat(history("p1", 5), List.of(one, one, one), List.of(log("p1", "mood", "concern", null, ago(2, 9))));
        assertTrue(detector.detect(NOW, UTC, List.of(EMMA), logs, List.of()).observations().isEmpty()); // 2 distinct, not 4

        logs.add(log("p1", "meal", "concern", null, ago(3, 9)));
        assertEquals(1, detector.detect(NOW, UTC, List.of(EMMA), logs, List.of()).observations().size());
    }

    @Test
    void aQuietBaselineIsDescribedAsAlmostNone() {
        Observation o = concernRun(3, 0).get(0);
        assertTrue(o.detail().contains("compared with almost none over the 4 weeks before"), o.detail());
    }

    @Test
    void anOddBaselineAverageKeepsOneDecimal() {
        Observation o = concernRun(4, 6).get(0);
        assertTrue(o.detail().contains("about 1.5 a week"), o.detail());
    }

    // ------------------------------------------------------------------ rule 2: nap_shorter

    @Test
    void napsShorterFiresWithTheNumbers() {
        List<Observation> found = napRun(40, 60);

        assertEquals(1, found.size());
        Observation o = found.get(0);
        assertEquals("nap_shorter", o.kind());
        assertEquals("The last 5 naps averaged 40 minutes, compared with 60 minutes for the 10 naps before them (20 minutes shorter). "
                + "This is an observation, not a conclusion.", o.detail());
        assertEquals(40.0, o.evidence().get("recentAverageMinutes"));
        assertEquals(60.0, o.evidence().get("earlierAverageMinutes"));
        assertEquals(20.0, o.evidence().get("dropMinutes"));
        assertEquals(33.3, o.evidence().get("dropPercent"));
        assertEquals("2026-12-10T08:00:00Z", o.windowStart()); // the oldest of the 5 recent naps
        assertEquals("2026-12-14T08:00:00Z", o.windowEnd());
    }

    @Test
    void napDropAtExactlyThirtyPercentFiresAndJustUnderDoesNot() {
        assertEquals(1, napRun(42, 60).size()); // drop 18 = exactly 30% of 60, and at least 15 minutes
        assertEquals(0, napRun(43, 60).size()); // drop 17 = 28.3%
    }

    @Test
    void napDropOfExactlyFifteenMinutesFiresAndFourteenDoesNot() {
        assertEquals(1, napRun(35, 50).size()); // drop 15 = exactly 30% of 50 and exactly 15 minutes
        assertEquals(0, napRun(36, 50).size()); // drop 14
    }

    @Test
    void thePercentRuleAndTheMinutesRuleAreBothRequired() {
        assertEquals(0, napRun(141, 200).size()); // 59 minutes, but only 29.5%
        assertEquals(1, napRun(140, 200).size()); // exactly 60 = 30%
        assertEquals(0, napRun(20, 30).size()); // 33% but only 10 minutes
    }

    @Test
    void napsNeedFifteenWithMinutes() {
        List<Integer> fourteen = napPattern(40, 60).subList(0, 14);
        assertTrue(detector.detect(NOW, UTC, List.of(EMMA), naps("p1", fourteen), List.of()).observations().isEmpty());

        List<LogEvent> withoutMinutes = new ArrayList<>(naps("p1", fourteen));
        withoutMinutes.add(log("p1", "nap", "neutral", null, ago(20, 8))); // a nap with no duration does not count
        assertTrue(detector.detect(NOW, UTC, List.of(EMMA), withoutMinutes, List.of()).observations().isEmpty());

        assertEquals(1, napRun(40, 60).size()); // exactly 15
    }

    @Test
    void napsUseTheNewestFiveNotTheOrderTheyArriveIn() {
        List<LogEvent> logs = naps("p1", napPattern(40, 60));
        Collections.shuffle(logs, new Random(7));
        assertEquals(1, detector.detect(NOW, UTC, List.of(EMMA), logs, List.of()).observations().size());

        List<LogEvent> reversed = naps("p1", napPattern(60, 40)); // newest naps are LONGER: no observation
        Collections.shuffle(reversed, new Random(7));
        assertTrue(detector.detect(NOW, UTC, List.of(EMMA), reversed, List.of()).observations().isEmpty());
    }

    @Test
    void napsOlderThanTheWindowAreIgnored() {
        List<LogEvent> logs = new ArrayList<>(naps("p1", napPattern(40, 60).subList(0, 13)));
        logs.add(log("p1", "nap", "neutral", 60, ago(36, 8)));
        logs.add(log("p1", "nap", "neutral", 60, ago(37, 8)));
        assertTrue(detector.detect(NOW, UTC, List.of(EMMA), logs, List.of()).observations().isEmpty()); // only 13 inside the window
    }

    @Test
    void duplicateAndFutureNapsDoNotCount() {
        List<LogEvent> logs = new ArrayList<>(naps("p1", napPattern(40, 60).subList(0, 14)));
        logs.add(logs.get(0)); // the same nap twice
        logs.add(log("p1", "nap", "neutral", 40, NOW.plusSeconds(3600))); // tomorrow
        assertTrue(detector.detect(NOW, UTC, List.of(EMMA), logs, List.of()).observations().isEmpty()); // 14 real naps
    }

    @Test
    void napsThatAreAllZeroOrGettingLongerAreSilentAndSafe() {
        assertEquals(0, napRun(0, 0).size());
        assertEquals(0, napRun(60, 40).size());
        assertEquals(1, napRun(0, 60).size());
    }

    // ------------------------------------------------------------------ rule 3: attendance_drop

    @Test
    void attendanceDropFiresWithTheNumbers() {
        List<Observation> found = attendanceRun(20, 3); // 20 baseline days = 5 a week; 3 recent <= 5 - 2

        assertEquals(1, found.size());
        Observation o = found.get(0);
        assertEquals("attendance_drop", o.kind());
        assertEquals("Checked in on 3 days in the last 7 days, compared with about 5 days a week over the 4 weeks before. "
                + "This is an observation, not a conclusion.", o.detail());
        assertEquals(3, o.evidence().get("recentDaysWithCheckIn"));
        assertEquals(20, o.evidence().get("baselineDaysWithCheckIn"));
        assertEquals(5.0, o.evidence().get("baselineWeeklyAverage"));
    }

    @Test
    void attendanceDropAtExactlyTwoDaysBelowTheAverageFiresAndOneDayAboveDoesNot() {
        assertEquals(1, attendanceRun(20, 3).size());
        assertEquals(0, attendanceRun(20, 4).size());
        assertEquals(1, attendanceRun(20, 0).size());
    }

    @Test
    void singularDayWording() {
        assertTrue(attendanceRun(20, 1).get(0).detail().startsWith("Checked in on 1 day in the last 7 days"));
    }

    @Test
    void attendanceNeedsAWeeklyAverageOfAtLeastThree() {
        assertEquals(1, attendanceRun(12, 1).size()); // 12 days = exactly 3 a week; 1 <= 3 - 2
        assertEquals(0, attendanceRun(11, 0).size()); // 2.75 a week is below the minimum, even with no visits at all
    }

    @Test
    void attendanceNeedsCheckInsOnEightDifferentBaselineDays() {
        PatternConfig lowBar = new PatternConfig(7, 28, 3, 2.0, 0.5, 5, 5, 10, 15, 30, 15, 2, 0.0, 8);
        PatternDetector d = new PatternDetector(lowBar);
        assertTrue(d.detect(NOW, UTC, List.of(EMMA), List.of(), checkInsOn("p1", range(7, 7))).observations().isEmpty()); // 7 days
        assertEquals(1, d.detect(NOW, UTC, List.of(EMMA), List.of(), checkInsOn("p1", range(7, 8))).observations().size()); // exactly 8
    }

    @Test
    void onlyCheckInsCountNotCheckOutsAndSeveralOnOneDayCountOnce() {
        List<CheckInEvent> events = new ArrayList<>(checkInsOn("p1", range(7, 20)));
        for (int d = 0; d < 6; d++) {
            events.add(new CheckInEvent("p1", "out", ago(d, 17))); // check-outs are not visits
        }
        events.add(in("p1", ago(0, 7)));
        events.add(in("p1", ago(0, 8)));
        events.add(in("p1", ago(0, 9))); // three check-ins today still make ONE day
        events.add(in("p1", ago(1, 9)));
        events.add(in("p1", ago(2, 9)));
        assertEquals(1, detector.detect(NOW, UTC, List.of(EMMA), List.of(), events).observations().size()); // 3 days <= 5 - 2
        events.add(in("p1", ago(3, 9)));
        assertTrue(detector.detect(NOW, UTC, List.of(EMMA), List.of(), events).observations().isEmpty()); // 4 days
    }

    @Test
    void futureCheckInsAreIgnored() {
        List<CheckInEvent> events = new ArrayList<>(checkInsOn("p1", range(7, 20)));
        events.addAll(checkInsOn("p1", List.of(0, 1, 2)));
        events.add(in("p1", NOW.plusSeconds(3600)));
        events.add(in("p1", NOW.plusSeconds(86400 * 2)));
        assertEquals(1, detector.detect(NOW, UTC, List.of(EMMA), List.of(), events).observations().size()); // still 3 days
    }

    // ------------------------------------------------------------------ time zones and daylight saving

    @Test
    void daysFollowTheCallersTimeZoneNotUtc() {
        ZoneId la = ZoneId.of("America/Los_Angeles");
        Instant nowLa = Instant.parse("2026-12-14T20:00:00Z"); // 12:00 in Los Angeles
        List<CheckInEvent> events = new ArrayList<>();
        for (int d = 7; d < 19; d++) { // 12 baseline days, two visits each: 00:30 and 23:30 LOCAL (two different UTC days)
            events.add(in("p1", ago(la, nowLa, d, 0, 30)));
            events.add(in("p1", ago(la, nowLa, d, 23, 30)));
        }
        events.add(in("p1", ago(la, nowLa, 0, 9, 0)));

        // In Los Angeles that is 12 days (3 a week) and 1 recent day: it fires.
        Detection local = detector.detect(nowLa, la, List.of(EMMA), List.of(), events);
        assertEquals(1, local.observations().size());
        assertEquals(12, local.observations().get(0).evidence().get("baselineDaysWithCheckIn"));
        // The very same instants read as UTC days would be 24 baseline days: a different answer, so the zone really is used.
        Detection utc = detector.detect(nowLa, UTC, List.of(EMMA), List.of(), events);
        assertTrue(utc.observations().isEmpty() || !Integer.valueOf(12).equals(utc.observations().get(0).evidence().get("baselineDaysWithCheckIn")));
    }

    @Test
    void aZoneFarAheadOfUtcGroupsDaysLocally() {
        ZoneId kiritimati = ZoneId.of("Pacific/Kiritimati"); // UTC+14
        Instant now = Instant.parse("2026-12-14T02:00:00Z"); // 16:00 on Dec 14 there
        List<CheckInEvent> events = new ArrayList<>();
        for (int d = 7; d < 27; d++) events.add(in("p1", ago(kiritimati, now, d, 0, 5)));
        events.add(in("p1", ago(kiritimati, now, 1, 0, 5)));
        events.add(in("p1", ago(kiritimati, now, 2, 0, 5)));
        events.add(in("p1", ago(kiritimati, now, 0, 0, 5)));

        Detection d = detector.detect(now, kiritimati, List.of(EMMA), List.of(), events);

        assertEquals(1, d.observations().size());
        assertEquals(20, d.observations().get(0).evidence().get("baselineDaysWithCheckIn"));
        assertEquals(3, d.observations().get(0).evidence().get("recentDaysWithCheckIn"));
    }

    @Test
    void aLateEveningEventBelongsToItsLocalDayAtTheWindowEdge() {
        ZoneId la = ZoneId.of("America/Los_Angeles");
        Instant nowLa = Instant.parse("2026-12-14T20:00:00Z");
        // 23:30 local on the 7th day back (Dec 7) is baseline; 00:30 local on Dec 8 is the first recent day.
        List<LogEvent> logs = new ArrayList<>();
        for (int d = 7; d < 12; d++) logs.add(log("p1", "note", "neutral", null, ago(la, nowLa, d, 8, 0)));
        logs.add(log("p1", "meal", "concern", null, ago(la, nowLa, 7, 23, 30)));
        logs.add(log("p1", "meal", "concern", null, ago(la, nowLa, 6, 0, 30)));
        logs.add(log("p1", "meal", "concern", null, ago(la, nowLa, 3, 9, 0)));
        assertTrue(detector.detect(nowLa, la, List.of(EMMA), logs, List.of()).observations().isEmpty()); // 2 recent
        logs.add(log("p1", "mood", "concern", null, ago(la, nowLa, 0, 9, 0)));
        assertEquals(1, detector.detect(nowLa, la, List.of(EMMA), logs, List.of()).observations().size()); // 3 recent
    }

    @Test
    void daylightSavingStartDoesNotMiscountDaysInTheWindow() {
        ZoneId la = ZoneId.of("America/Los_Angeles"); // clocks go forward on 2026-03-08, inside the baseline
        Instant now = Instant.parse("2026-03-20T19:00:00Z"); // noon on Mar 20 in Los Angeles (UTC-7 by then; UTC-8 before Mar 8)
        List<CheckInEvent> events = new ArrayList<>();
        for (int d = 7; d < 35; d++) { // two visits every local day: just after midnight and just before midnight, in LOCAL time
            events.add(in("p1", ago(la, now, d, 0, 30)));
            events.add(in("p1", ago(la, now, d, 23, 30)));
        }
        events.add(in("p1", ago(la, now, 1, 9, 0)));
        events.add(in("p1", ago(la, now, 0, 9, 0)));

        Detection d = detector.detect(now, la, List.of(EMMA), List.of(), events);

        assertEquals(1, d.observations().size());
        assertEquals(28, d.observations().get(0).evidence().get("baselineDaysWithCheckIn")); // exactly 28, no day lost, doubled or shifted
        assertEquals(2, d.observations().get(0).evidence().get("recentDaysWithCheckIn"));
    }

    @Test
    void daylightSavingEndInTheSouthernHemisphereDoesNotMiscountEither() {
        ZoneId sydney = ZoneId.of("Australia/Sydney"); // clocks go back on 2026-04-05; before that it is UTC+11, after it UTC+10
        Instant now = Instant.parse("2026-04-10T02:00:00Z"); // noon on Apr 10 in Sydney
        List<CheckInEvent> events = new ArrayList<>();
        for (int d = 7; d < 35; d++) {
            events.add(in("p1", ago(sydney, now, d, 0, 30)));
            events.add(in("p1", ago(sydney, now, d, 23, 30)));
        }
        events.add(in("p1", ago(sydney, now, 1, 6, 0)));
        events.add(in("p1", ago(sydney, now, 0, 6, 0)));

        Detection d = detector.detect(now, sydney, List.of(EMMA), List.of(), events);

        assertEquals(1, d.observations().size());
        assertEquals(28, d.observations().get(0).evidence().get("baselineDaysWithCheckIn"));
        assertEquals(2, d.observations().get(0).evidence().get("recentDaysWithCheckIn"));
    }

    // ------------------------------------------------------------------ people, coverage, ordering

    @Test
    void peopleWhoAreNotInTheListAreIgnoredIncludingArchivedOnes() {
        // The reader never returns archived people, so an archived child is simply absent from the list.
        List<LogEvent> logs = concat(history("archived", 5), recentConcerns("archived", cats(6, 0)));
        Detection d = detector.detect(NOW, UTC, List.of(EMMA), logs, List.of());
        assertTrue(d.observations().isEmpty());
        assertEquals(1, d.peopleConsidered());
        assertEquals(0, d.peopleWithEnoughHistory());
    }

    @Test
    void eachPersonIsEvaluatedOnTheirOwnData() {
        List<LogEvent> logs = concat(history("p1", 5), recentConcerns("p1", cats(4, 0)), history("p2", 5), recentConcerns("p2", cats(1, 0)));
        Detection d = detector.detect(NOW, UTC, List.of(EMMA, LIAM), logs, List.of());
        assertEquals(1, d.observations().size());
        assertEquals("p1", d.observations().get(0).personId());
        assertEquals(2, d.peopleConsidered());
        assertEquals(2, d.peopleWithEnoughHistory());
    }

    @Test
    void peopleWithMoreObservationsComeFirstThenByNameAndTheOrderIsStable() {
        PersonRef zed = new PersonRef("z", "Zed", "A");
        PersonRef amy = new PersonRef("a", "amy", "B");
        PersonRef bob = new PersonRef("b", "Bob", "C");
        List<LogEvent> logs = new ArrayList<>();
        for (PersonRef p : List.of(zed, amy, bob)) {
            logs.addAll(history(p.id(), 5));
            logs.addAll(recentConcerns(p.id(), cats(4, 0)));
        }
        logs.addAll(naps("z", napPattern(40, 60))); // Zed gets a second observation

        Detection d = detector.detect(NOW, UTC, List.of(amy, bob, zed), logs, List.of());
        List<String> order = d.observations().stream().map(o -> o.personId() + ":" + o.kind()).toList();
        assertEquals(List.of("z:concern_increase", "z:nap_shorter", "a:concern_increase", "b:concern_increase"), order);

        List<PersonRef> reversedPeople = new ArrayList<>(List.of(amy, bob, zed));
        Collections.reverse(reversedPeople);
        List<LogEvent> reversedLogs = new ArrayList<>(logs);
        Collections.reverse(reversedLogs);
        assertEquals(d.observations(), detector.detect(NOW, UTC, reversedPeople, reversedLogs, List.of()).observations());
    }

    @Test
    void unusableEventsAreSkippedAndCountedNeverThrownOn() {
        List<LogEvent> logs = new ArrayList<>(List.of(log(null, "meal", "concern", null, ago(1, 8)), log("p1", null, "concern", null, ago(1, 8)),
                log("p1", "meal", null, null, ago(1, 8)), log("p1", "meal", "concern", null, null)));
        logs.add(null);
        List<CheckInEvent> checkIns = new ArrayList<>(List.of(new CheckInEvent(null, "in", ago(1, 8)), new CheckInEvent("p1", null, ago(1, 8)),
                new CheckInEvent("p1", "in", null)));

        Detection d = detector.detect(NOW, UTC, List.of(EMMA), logs, checkIns);

        assertEquals(8, d.skippedEvents());
        assertTrue(d.observations().isEmpty());
    }

    @Test
    void nullInputsAndEmptyInputsAreFine() {
        Detection d = detector.detect(NOW, UTC, null, null, null);
        assertEquals(0, d.peopleConsidered());
        assertTrue(d.observations().isEmpty());
        assertEquals(1, detector.detect(NOW, UTC, List.of(EMMA, EMMA, LIAM), List.of(), List.of()).peopleConsidered() - 1); // duplicates collapse
    }

    @Test
    void anUnknownCategoryOrToneNeverBreaksAnything() {
        List<LogEvent> logs = new ArrayList<>(history("p1", 5));
        logs.add(log("p1", "something-new", "weird", null, ago(1, 9)));
        logs.add(log("p1", "nap", "neutral", -5, ago(2, 9)));
        assertNotNull(detector.detect(NOW, UTC, List.of(EMMA), logs, List.of()));
    }

    // ------------------------------------------------------------------ wording

    @Test
    void noObservationEverUsesMedicalOrDiagnosticWords() {
        List<LogEvent> logs = new ArrayList<>(concat(history("p1", 5), baselineConcerns("p1", 2, 5), recentConcerns("p1", List.of("meal", "mood", "health", "incident", "nap", "activity", "note"))));
        logs.addAll(naps("p1", napPattern(30, 70)));
        List<CheckInEvent> events = new ArrayList<>(checkInsOn("p1", range(7, 20)));

        List<Observation> found = detector.detect(NOW, UTC, List.of(EMMA), logs, events).observations();

        assertEquals(List.of("concern_increase", "nap_shorter", "attendance_drop"), found.stream().map(Observation::kind).toList());
        for (Observation o : found) {
            String text = (o.title() + " " + o.detail()).toLowerCase(Locale.ROOT);
            for (String banned : List.of("diagnos", "disorder", "illness", "disease", "condition", "symptom", "doctor", "medical", "treat", "should", "must", "problem")) {
                assertFalse(text.contains(banned), banned + " in: " + text);
            }
            assertTrue(o.detail().endsWith("This is an observation, not a conclusion."));
        }
    }

    @Test
    void invalidConfigurationIsRefused() {
        assertThrows(IllegalArgumentException.class, () -> new PatternConfig(0, 28, 3, 2.0, 0.5, 5, 5, 10, 15, 30, 15, 2, 3.0, 8));
        assertThrows(IllegalArgumentException.class, () -> new PatternConfig(7, 28, 3, 2.0, 0.5, 5, 5, 10, 14, 30, 15, 2, 3.0, 8)); // fewer naps needed than are compared
    }
}
