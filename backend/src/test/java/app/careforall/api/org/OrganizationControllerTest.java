package app.careforall.api.org;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import app.careforall.api.auth.AuthUser;
import app.careforall.api.auth.TokenVerifier;
import app.careforall.api.config.AppProperties;
import app.careforall.api.config.SecurityConfig;
import app.careforall.api.web.OrganizationController;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(OrganizationController.class)
@Import(SecurityConfig.class)
@EnableConfigurationProperties(AppProperties.class)
class OrganizationControllerTest {

    @Autowired
    MockMvc mvc;

    @MockitoBean
    TokenVerifier verifier;

    @MockitoBean
    OrganizationLookup lookup;

    @BeforeEach
    void signedIn() throws Exception {
        when(verifier.verify("t")).thenReturn(new AuthUser("u1"));
    }

    @Test
    void aMemberGetsTheirOrganization() throws Exception {
        when(lookup.findFor("u1")).thenReturn(new LookupResult.Found(new OrganizationView("o1", "Little Stars", "childcare", List.of("overview", "people"), "owner")));

        mvc.perform(get("/api/organization").header("Authorization", "Bearer t"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Little Stars"))
                .andExpect(jsonPath("$.role").value("owner"));
    }

    @Test
    void noOrganizationIs404() throws Exception {
        when(lookup.findFor("u1")).thenReturn(new LookupResult.NoOrganization());

        mvc.perform(get("/api/organization").header("Authorization", "Bearer t"))
                .andExpect(status().isNotFound())
                .andExpect(content().json("{\"error\":\"no_organization\"}", true));
    }

    @Test
    void notAMemberIs403() throws Exception {
        when(lookup.findFor("u1")).thenReturn(new LookupResult.NotAMember());

        mvc.perform(get("/api/organization").header("Authorization", "Bearer t"))
                .andExpect(status().isForbidden())
                .andExpect(content().json("{\"error\":\"forbidden\"}", true));
    }

    @Test
    void whenTheDatabaseCannotBeReachedTheAnswerIs503NotForbidden() throws Exception {
        when(lookup.findFor("u1")).thenThrow(new LookupUnavailableException("timeout", null));

        mvc.perform(get("/api/organization").header("Authorization", "Bearer t"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(content().json("{\"error\":\"unavailable\"}", true));
    }

    @Test
    void withoutATokenIs401() throws Exception {
        mvc.perform(get("/api/organization")).andExpect(status().isUnauthorized());
    }
}
