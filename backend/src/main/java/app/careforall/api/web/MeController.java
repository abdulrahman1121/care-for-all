package app.careforall.api.web;

import app.careforall.api.auth.AuthUser;
import java.util.Map;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class MeController {

    /** Proves the sign-in token was checked: it answers with the id from the token, not anything the caller typed. */
    @GetMapping("/api/me")
    public Map<String, String> me(@AuthenticationPrincipal AuthUser user) {
        return Map.of("uid", user.uid());
    }
}
