package app.careforall.api.insights;

import java.util.Map;

/** One calm, factual observation about one person. Never a diagnosis. */
public record Observation(String personId, String personName, String kind, String title, String detail, Map<String, Object> evidence,
                          String windowStart, String windowEnd) {}
