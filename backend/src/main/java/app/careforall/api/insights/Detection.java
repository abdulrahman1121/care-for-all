package app.careforall.api.insights;

import java.util.List;

/**
 * @param peopleWithEnoughHistory people for whom at least one rule had enough history to be evaluated
 * @param skippedEvents           events that were unusable (missing fields) and ignored
 */
public record Detection(List<Observation> observations, int peopleConsidered, int peopleWithEnoughHistory, int skippedEvents) {}
