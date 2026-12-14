package app.careforall.api.insights;

/**
 * Every threshold used by PatternDetector, by name, so nothing is a hidden number in the logic and a test can
 * check each one at its boundary. "Recent" is the last recentDays calendar days (today included); "baseline" is the
 * baselineDays calendar days before that.
 */
public record PatternConfig(
        int recentDays,
        int baselineDays,
        // Rule 1: more concerning notes than usual
        int concernMinRecent,
        double concernRatio,
        double concernBaselineFloorPerWeek,
        int concernMinHistoryDays,
        // Rule 2: shorter naps
        int napRecentCount,
        int napEarlierCount,
        int napMinNaps,
        int napMinDropPercent,
        int napMinDropMinutes,
        // Rule 3: fewer days attended
        int attendanceMinDropDays,
        double attendanceMinBaselineDaysPerWeek,
        int attendanceMinHistoryDays) {

    public PatternConfig {
        if (recentDays < 1 || baselineDays < recentDays || napRecentCount < 1 || napEarlierCount < 1 || napMinNaps < napRecentCount + napEarlierCount
                || napMinDropPercent < 0 || napMinDropMinutes < 0) {
            throw new IllegalArgumentException("Invalid pattern configuration");
        }
    }

    public static PatternConfig defaults() {
        return new PatternConfig(7, 28, 3, 2.0, 0.5, 5, 5, 10, 15, 30, 15, 2, 3.0, 8);
    }

    /** How many "recent-sized" weeks the baseline spans (4.0 by default). */
    double baselineWeeks() {
        return baselineDays / (double) recentDays;
    }
}
