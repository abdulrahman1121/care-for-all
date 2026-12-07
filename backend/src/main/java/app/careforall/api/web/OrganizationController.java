package app.careforall.api.web;

import app.careforall.api.auth.AuthUser;
import app.careforall.api.org.LookupResult;
import app.careforall.api.org.LookupUnavailableException;
import app.careforall.api.org.OrganizationLookup;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class OrganizationController {

    private final OrganizationLookup lookup;

    public OrganizationController(OrganizationLookup lookup) {
        this.lookup = lookup;
    }

    /** The caller's own organization. The uid comes from the verified token, never from the request. */
    @GetMapping("/api/organization")
    public ResponseEntity<?> myOrganization(@AuthenticationPrincipal AuthUser user) throws LookupUnavailableException {
        return switch (lookup.findFor(user.uid())) {
            case LookupResult.Found found -> ResponseEntity.ok(found.organization());
            case LookupResult.NoOrganization none -> ResponseEntity.status(HttpStatus.NOT_FOUND).body(new ApiError("no_organization"));
            case LookupResult.NotAMember denied -> ResponseEntity.status(HttpStatus.FORBIDDEN).body(new ApiError("forbidden"));
        };
    }

    // We don't know the answer, so say so (503): the app can retry. Never answer "forbidden" for "I couldn't look".
    @ExceptionHandler(LookupUnavailableException.class)
    ResponseEntity<ApiError> unavailable() {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(new ApiError("unavailable"));
    }
}
