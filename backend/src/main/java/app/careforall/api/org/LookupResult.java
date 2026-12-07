package app.careforall.api.org;

/** The three honest answers to "which organization does this person belong to?". */
public sealed interface LookupResult {

    /** They belong to this organization. */
    record Found(OrganizationView organization) implements LookupResult {}

    /** They have not registered an organization yet. */
    record NoOrganization() implements LookupResult {}

    /** Their profile points at an organization they are not a member of, or that cannot be read as valid data. */
    record NotAMember() implements LookupResult {}
}
