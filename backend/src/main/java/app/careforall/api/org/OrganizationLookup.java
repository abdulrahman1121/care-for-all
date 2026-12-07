package app.careforall.api.org;

public interface OrganizationLookup {
    LookupResult findFor(String uid) throws LookupUnavailableException;
}
