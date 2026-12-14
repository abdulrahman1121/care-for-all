package app.careforall.api.logs;

/** One person an ambiguous name could refer to. The name is "Emma H." style (first name plus last initial). */
public record Candidate(String personId, String name) {}
