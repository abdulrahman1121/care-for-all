package app.careforall.api.auth;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import app.careforall.api.config.AppProperties;
import app.careforall.api.config.SecurityConfig;
import app.careforall.api.org.OrganizationLookup;
import app.careforall.api.web.HealthController;
import app.careforall.api.web.MeController;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest({HealthController.class, MeController.class})
@Import(SecurityConfig.class)
@EnableConfigurationProperties(AppProperties.class)
class ApiSecurityTest {

    @Autowired
    MockMvc mvc;

    @MockitoBean
    TokenVerifier verifier;

    @MockitoBean
    OrganizationLookup lookup; // not used here, but the security setup scans for it

    @Test
    void healthIsPublic() throws Exception {
        mvc.perform(get("/api/health")).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ok"));
    }

    @Test
    void aProtectedEndpointWithoutATokenIs401() throws Exception {
        mvc.perform(get("/api/me")).andExpect(status().isUnauthorized());
    }

    @Test
    void aBadTokenIs401WithAGenericBody() throws Exception {
        when(verifier.verify("forged")).thenThrow(new InvalidTokenException("signature mismatch"));

        mvc.perform(get("/api/me").header("Authorization", "Bearer forged"))
                .andExpect(status().isUnauthorized())
                .andExpect(content().json("{\"error\":\"invalid_token\"}", true)); // no hint about WHY it failed
    }

    @Test
    void aBadTokenIsRejectedEvenOnAPublicEndpoint() throws Exception {
        when(verifier.verify("forged")).thenThrow(new InvalidTokenException("x"));

        mvc.perform(get("/api/health").header("Authorization", "Bearer forged")).andExpect(status().isUnauthorized());
    }

    @Test
    void whenTokensCannotBeCheckedTheAnswerIs503NotAnd401() throws Exception {
        when(verifier.verify("any")).thenThrow(new TokenVerifierUnavailableException("keys unreachable", null));

        // 401 would make the app sign the person out; 503 tells it to try again.
        mvc.perform(get("/api/me").header("Authorization", "Bearer any")).andExpect(status().isServiceUnavailable());
    }

    @Test
    void aValidTokenAnswersWithTheUidFromTheToken() throws Exception {
        when(verifier.verify("good")).thenReturn(new AuthUser("user-1"));

        // The ?uid= in the URL is ignored: identity comes only from the verified token.
        mvc.perform(get("/api/me?uid=somebody-else").header("Authorization", "Bearer good"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.uid").value("user-1"));
    }

    @Test
    void anAuthorizationHeaderThatIsNotBearerIsTreatedAsNoCredentials() throws Exception {
        mvc.perform(get("/api/me").header("Authorization", "Basic dXNlcjpwYXNz")).andExpect(status().isUnauthorized());
    }
}
