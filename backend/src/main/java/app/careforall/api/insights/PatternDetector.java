package app.careforall.api.insights;

import app.careforall.api.data.CheckInEvent;
import app.careforall.api.data.LogEvent;
import app.careforall.api.data.PersonRef;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * Looks for changes in a person's own recent logs compared with their own earlier logs. Pure: no database, no clock
 * (the caller passes "now" and the time zone), so it is deterministic and every threshold can be tested at its boundary.
 *
 * <p>Each rule stays silent unless there is enough history, because a "change" measured against almost nothing is
 * noise. All wording is observational ("This is an observation, not a conclusion"); nothing here names a condition,
 * a cause or a medical term.
 *
 * <p>Days are the caller's local calendar days (so a 23:30 event in Los Angeles is that evening's, not the next UTC day's).
 * Recent = the last recentDays local days including today; baseline = the baselineDays local days before that.
 * Events dated after "now" are ignored. Identical log entries (same person, category, tone, minutes and time) are counted once.
 */
public class PatternDetector {

    public static final String CONCERN_INCREASE = "concern_increase";
    public static final String NAP_SHORTER = "nap_shorter";
    public static final String ATTENDANCE_DROP = "attendance_drop";

    private static final String OBSERVATION_NOT_CONCLUSION = "This is an observation, not a conclusion.";

    private final PatternConfig config;

    public PatternDetector(PatternConfig config) {
        this.config = config;
    }

    public Detection detect(Instant now, ZoneId zone, List<PersonRef> people, List<LogEvent> logs, List<CheckInEvent> checkIns) {
        LocalDate today = now.atZone(zone).toLocalDate();
        Instant recentStart = today.minusDays(config.recentDays() - 1L).atStartOfDay(zone).toInstant();
        Instant baselineStart = today.minusDays(config.recentDays() - 1L + config.baselineDays()).atStartOfDay(zone).toInstant();

        int skipped = 0;
        Map<String, Set<LogEvent>> logsByPerson = new HashMap<>();
        for (LogEvent e : logs == null ? List.<LogEvent>of() : logs) {
            if (e == null || e.personId() == null || e.category() == null || e.tone() == null || e.loggedAt() == null) {
                skipped++;
            } else if (!e.loggedAt().isAfter(now)) { // future-dated entries are ignored
                logsByPerson.computeIfAbsent(e.personId(), k -> new LinkedHashSet<>()).add(e); // a Set: identical entries count once
            }
        }
        Map<String, List<CheckInEvent>> checkInsByPerson = new HashMap<>();
        for (CheckInEvent e : checkIns == null ? List.<CheckInEvent>of() : checkIns) {
            if (e == null || e.personId() == null || e.kind() == null || e.at() == null) {
                skipped++;
            } else if (!e.at().isAfter(now) && e.kind().equals("in")) {
                checkInsByPerson.computeIfAbsent(e.personId(), k -> new ArrayList<>()).add(e);
            }
        }

        Map<String, PersonRef> distinctPeople = new LinkedHashMap<>();
        for (PersonRef p : people == null ? List.<PersonRef>of() : people) {
            if (p != null && p.id() != null) {
                distinctPeople.putIfAbsent(p.id(), p);
            }
        }

        record PersonResult(PersonRef person, List<Observation> observations) {}
        List<PersonResult> results = new ArrayList<>();
        int enoughHistory = 0;
        Window window = new Window(now, zone, recentStart, baselineStart);
        for (PersonRef person : distinctPeople.values()) {
            List<Observation> found = new ArrayList<>();
            boolean[] evaluated = new boolean[1];
            Set<LogEvent> personLogs = logsByPerson.getOrDefault(person.id(), Set.of());
            concernIncrease(person, personLogs, window, found, evaluated);
            napShorter(person, personLogs, window, found, evaluated);
            attendanceDrop(person, checkInsByPerson.getOrDefault(person.id(), List.of()), window, found, evaluated);
            if (evaluated[0]) {
                enoughHistory++;
            }
            if (!found.isEmpty()) {
                results.add(new PersonResult(person, found));
            }
        }

        // People with more observations first, then by name (then id) so the order never depends on the database.
        results.sort(Comparator.<PersonResult>comparingInt(r -> -r.observations.size())
                .thenComparing(r -> r.person.displayName().toLowerCase(Locale.ROOT))
                .thenComparing(r -> r.person.id()));
        List<Observation> ordered = new ArrayList<>();
        results.forEach(r -> ordered.addAll(r.observations));
        return new Detection(List.copyOf(ordered), distinctPeople.size(), enoughHistory, skipped);
    }

    private record Window(Instant now, ZoneId zone, Instant recentStart, Instant baselineStart) {
        boolean recent(Instant t) {
            return !t.isBefore(recentStart) && !t.isAfter(now);
        }

        boolean baseline(Instant t) {
            return !t.isBefore(baselineStart) && t.isBefore(recentStart);
        }

        LocalDate day(Instant t) {
            return t.atZone(zone).toLocalDate();
        }
    }

    // ------------------------------------------------------------ rule 1

    private void concernIncrease(PersonRef person, Set<LogEvent> logs, Window w, List<Observation> out, boolean[] evaluated) {
        Set<LocalDate> baselineLogDays = new HashSet<>();
        int recentConcerns = 0;
        int baselineConcerns = 0;
        Map<String, Integer> recentByCategory = new TreeMap<>();
        for (LogEvent e : logs) {
            if (w.baseline(e.loggedAt())) {
                baselineLogDays.add(w.day(e.loggedAt()));
                if (e.tone().equals("concern")) {
                    baselineConcerns++;
                }
            } else if (w.recent(e.loggedAt()) && e.tone().equals("concern")) {
                recentConcerns++;
                recentByCategory.merge(e.category(), 1, Integer::sum);
            }
        }
        if (baselineLogDays.size() < config.concernMinHistoryDays()) {
            return; // not enough history to say what is usual for this person
        }
        evaluated[0] = true;
        double weeklyAverage = baselineConcerns / config.baselineWeeks();
        double baseline = Math.max(weeklyAverage, config.concernBaselineFloorPerWeek()); // a quiet history still needs a real jump
        if (recentConcerns < config.concernMinRecent() || recentConcerns < config.concernRatio() * baseline) {
            return;
        }

        List<Map.Entry<String, Integer>> categories = new ArrayList<>(recentByCategory.entrySet());
        categories.sort(Map.Entry.<String, Integer>comparingByValue().reversed().thenComparing(Map.Entry.comparingByKey()));
        StringBuilder byCategory = new StringBuilder();
        for (Map.Entry<String, Integer> c : categories) {
            byCategory.append(byCategory.isEmpty() ? "" : ", ").append(c.getValue()).append(" about ").append(categoryWords(c.getKey()));
        }
        String compared = weeklyAverage < 0.5 ? "almost none" : "about " + number(weeklyAverage) + " a week";
        Map<String, Object> evidence = new LinkedHashMap<>();
        evidence.put("recentConcernCount", recentConcerns);
        evidence.put("recentConcernByCategory", new LinkedHashMap<>(recentByCategory));
        evidence.put("baselineConcernCount", baselineConcerns);
        evidence.put("baselineWeeklyAverage", round1(weeklyAverage));
        evidence.put("baselineDaysWithLogs", baselineLogDays.size());
        evidence.put("recentDays", config.recentDays());
        evidence.put("baselineDays", config.baselineDays());
        out.add(new Observation(person.id(), person.displayName(), CONCERN_INCREASE, "More concerning notes than usual",
                recentConcerns + " concerning notes in the last " + config.recentDays() + " days (" + byCategory + "), compared with "
                        + compared + " over the " + (int) config.baselineWeeks() + " weeks before. " + OBSERVATION_NOT_CONCLUSION,
                evidence, w.recentStart.toString(), w.now.toString()));
    }

    // ------------------------------------------------------------ rule 2

    private void napShorter(PersonRef person, Set<LogEvent> logs, Window w, List<Observation> out, boolean[] evaluated) {
        List<LogEvent> naps = new ArrayList<>();
        for (LogEvent e : logs) {
            if (e.category().equals("nap") && e.minutes() != null && !e.loggedAt().isBefore(w.baselineStart)) {
                naps.add(e);
            }
        }
        if (naps.size() < config.napMinNaps()) {
            return;
        }
        evaluated[0] = true;
        // Newest first; ties broken by minutes so the order never depends on how the database returned them.
        naps.sort(Comparator.comparing(LogEvent::loggedAt).reversed().thenComparing(LogEvent::minutes));
        List<LogEvent> recent = naps.subList(0, config.napRecentCount());
        List<LogEvent> earlier = naps.subList(config.napRecentCount(), config.napRecentCount() + config.napEarlierCount());
        long recentSum = recent.stream().mapToLong(LogEvent::minutes).sum();
        long earlierSum = earlier.stream().mapToLong(LogEvent::minutes).sum();
        long nR = recent.size();
        long nE = earlier.size();
        // Whole-number arithmetic (no rounding errors at the boundary). With avgE = earlierSum/nE and avgR = recentSum/nR:
        // drop = avgE - avgR, scaled by nE*nR so it stays an integer.
        long scaledDrop = earlierSum * nR - recentSum * nE;
        boolean enoughPercent = scaledDrop * 100 >= (long) config.napMinDropPercent() * earlierSum * nR;
        boolean enoughMinutes = scaledDrop >= (long) config.napMinDropMinutes() * nE * nR;
        if (scaledDrop <= 0 || !enoughPercent || !enoughMinutes) {
            return;
        }

        double recentAvg = recentSum / (double) nR;
        double earlierAvg = earlierSum / (double) nE;
        double drop = earlierAvg - recentAvg;
        Map<String, Object> evidence = new LinkedHashMap<>();
        evidence.put("recentNapCount", nR);
        evidence.put("earlierNapCount", nE);
        evidence.put("recentAverageMinutes", round1(recentAvg));
        evidence.put("earlierAverageMinutes", round1(earlierAvg));
        evidence.put("dropMinutes", round1(drop));
        evidence.put("dropPercent", round1(100 * drop / earlierAvg));
        out.add(new Observation(person.id(), person.displayName(), NAP_SHORTER, "Naps have been shorter lately",
                "The last " + nR + " naps averaged " + number(recentAvg) + " minutes, compared with " + number(earlierAvg) + " minutes for the "
                        + nE + " naps before them (" + number(drop) + " minutes shorter). " + OBSERVATION_NOT_CONCLUSION,
                evidence, recent.get(recent.size() - 1).loggedAt().toString(), recent.get(0).loggedAt().toString()));
    }

    // ------------------------------------------------------------ rule 3

    private void attendanceDrop(PersonRef person, List<CheckInEvent> checkIns, Window w, List<Observation> out, boolean[] evaluated) {
        Set<LocalDate> recentDays = new HashSet<>();
        Set<LocalDate> baselineDays = new HashSet<>();
        for (CheckInEvent e : checkIns) {
            if (w.recent(e.at())) {
                recentDays.add(w.day(e.at()));
            } else if (w.baseline(e.at())) {
                baselineDays.add(w.day(e.at()));
            }
        }
        if (baselineDays.size() < config.attendanceMinHistoryDays()) {
            return;
        }
        evaluated[0] = true;
        double weeklyAverage = baselineDays.size() / config.baselineWeeks();
        if (weeklyAverage < config.attendanceMinBaselineDaysPerWeek() || recentDays.size() > weeklyAverage - config.attendanceMinDropDays()) {
            return;
        }
        Map<String, Object> evidence = new LinkedHashMap<>();
        evidence.put("recentDaysWithCheckIn", recentDays.size());
        evidence.put("baselineDaysWithCheckIn", baselineDays.size());
        evidence.put("baselineWeeklyAverage", round1(weeklyAverage));
        evidence.put("recentDays", config.recentDays());
        evidence.put("baselineDays", config.baselineDays());
        out.add(new Observation(person.id(), person.displayName(), ATTENDANCE_DROP, "Fewer days attended than usual",
                "Checked in on " + days(recentDays.size()) + " in the last " + config.recentDays() + " days, compared with about "
                        + number(weeklyAverage) + " days a week over the " + (int) config.baselineWeeks() + " weeks before. " + OBSERVATION_NOT_CONCLUSION,
                evidence, w.recentStart.toString(), w.now.toString()));
    }

    // ------------------------------------------------------------ wording helpers

    private static String days(int n) {
        return n + (n == 1 ? " day" : " days");
    }

    private static String categoryWords(String category) {
        return switch (category) {
            case "meal" -> "meals";
            case "nap" -> "naps";
            case "mood" -> "mood";
            case "health" -> "health";
            case "incident" -> "incidents";
            case "activity" -> "activities";
            case "note" -> "general notes";
            default -> category;
        };
    }

    private static double round1(double v) {
        return Math.round(v * 10.0) / 10.0;
    }

    /** 4 not 4.0, but 1.5 stays 1.5. */
    private static String number(double v) {
        double r = round1(v);
        return r == Math.rint(r) ? String.valueOf((long) r) : String.valueOf(r);
    }
}
