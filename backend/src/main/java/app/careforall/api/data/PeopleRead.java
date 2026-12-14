package app.careforall.api.data;

import java.util.List;

/**
 * The non-archived people of an organization.
 *
 * @param truncated true when the per-call cap was reached, so some people were not read
 * @param skipped   documents that were malformed (missing or wrong-typed fields) and ignored
 */
public record PeopleRead(List<PersonRef> people, boolean truncated, int skipped) {}
