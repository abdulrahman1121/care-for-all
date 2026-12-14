package app.careforall.api.web;

import app.careforall.api.org.LookupResult;
import app.careforall.api.org.LookupUnavailableException;
import app.careforall.api.org.OrganizationLookup;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/** Shared by every endpoint that works on "the caller's own organization": the id always comes from the permission lookup. */
@Component
public class MemberResolver {

    private final OrganizationLookup lookup;

    public MemberResolver(OrganizationLookup lookup) {
        this.lookup = lookup;
    }

    /** @return the id of the organization the caller is a member of; throws ApiException (404/403) or LookupUnavailableException (503) otherwise */
    public String orgIdFor(String uid) throws LookupUnavailableException {
        return switch (lookup.findFor(uid)) {
            case LookupResult.Found found -> found.organization().id();
            case LookupResult.NoOrganization none -> throw new ApiException(HttpStatus.NOT_FOUND, "no_organization");
            case LookupResult.NotAMember denied -> throw new ApiException(HttpStatus.FORBIDDEN, "forbidden");
        };
    }
}
