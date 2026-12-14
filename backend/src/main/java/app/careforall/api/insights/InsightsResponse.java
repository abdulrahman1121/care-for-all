package app.careforall.api.insights;

import java.util.List;

public record InsightsResponse(String generatedAt, String timezone, String disclaimer, Coverage coverage, boolean truncated, int skippedDocuments,
                               List<Observation> observations) {

    public static final String DISCLAIMER = "These are observations from your own logs, not diagnoses or conclusions.";

    public record Coverage(int peopleConsidered, int peopleWithEnoughHistory) {}
}
