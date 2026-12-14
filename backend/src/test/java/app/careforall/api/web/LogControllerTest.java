package app.careforall.api.web;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import app.careforall.api.auth.AuthUser;
import app.careforall.api.auth.InvalidTokenException;
import app.careforall.api.auth.TokenVerifier;
import app.careforall.api.config.AppProperties;
import app.careforall.api.config.SecurityConfig;
import app.careforall.api.data.DataUnavailableException;
import app.careforall.api.data.OrgDataReader;
import app.careforall.api.data.PeopleRead;
import app.careforall.api.data.PersonRef;
import app.careforall.api.logs.RuleBasedLogInterpreter;
import app.careforall.api.org.LookupResult;
import app.careforall.api.org.LookupUnavailableException;
import app.careforall.api.org.OrganizationLookup;
import app.careforall.api.org.OrganizationView;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@WebMvcTest(LogController.class)
@Import({SecurityConfig.class, MemberResolver.class, RuleBasedLogInterpreter.class})
@EnableConfigurationProperties(AppProperties.class)
class LogControllerTest {

    @Autowired
    MockMvc mvc;

    @MockitoBean
    TokenVerifier verifier;

    @MockitoBean
    OrganizationLookup lookup;

    @MockitoBean
    OrgDataReader reader;

    @BeforeEach
    void signedInMember() throws Exception {
        when(verifier.verify("t")).thenReturn(new AuthUser("u1"));
        when(lookup.findFor("u1")).thenReturn(new LookupResult.Found(new OrganizationView("org1", "Little Stars", "childcare", List.of("people"), "owner")));
        when(reader.readPeople("org1")).thenReturn(new PeopleRead(List.of(new PersonRef("p1", "Emma", "Hopper")), false, 0));
    }

    MockHttpServletRequestBuilder parse(String json) {
        return post("/api/logs/parse").header("Authorization", "Bearer t").contentType(MediaType.APPLICATION_JSON).content(json);
    }

    @Test
    void aMemberGetsProposedEntries() throws Exception {
        mvc.perform(parse("{\"text\":\"Emma ate all her lunch and napped for 45 minutes\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.entries.length()").value(2))
                .andExpect(jsonPath("$.entries[0].personId").value("p1"))
                .andExpect(jsonPath("$.entries[0].personName").value("Emma H."))
                .andExpect(jsonPath("$.entries[0].category").value("meal"))
                .andExpect(jsonPath("$.entries[0].tone").value("positive"))
                .andExpect(jsonPath("$.entries[0].minutes").doesNotExist())
                .andExpect(jsonPath("$.entries[1].category").value("nap"))
                .andExpect(jsonPath("$.entries[1].minutes").value(45))
                .andExpect(jsonPath("$.entries[1].candidates.length()").value(0))
                .andExpect(jsonPath("$.warnings.length()").value(0))
                .andExpect(jsonPath("$.truncated").value(false));
    }

    @Test
    void theOrganizationIdComesFromTheLookupNeverFromTheRequest() throws Exception {
        mvc.perform(post("/api/logs/parse?orgId=evil&uid=u2").header("Authorization", "Bearer t").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"Emma napped\",\"orgId\":\"evil\",\"uid\":\"u2\"}"))
                .andExpect(status().isOk());

        verify(lookup).findFor("u1");
        verify(reader).readPeople("org1");
        verify(reader, org.mockito.Mockito.never()).readPeople("evil");
    }

    @Test
    void aTruncatedRosterIsReportedNotAnError() throws Exception {
        when(reader.readPeople("org1")).thenReturn(new PeopleRead(List.of(), true, 3));

        mvc.perform(parse("{\"text\":\"Emma napped\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.truncated").value(true))
                .andExpect(jsonPath("$.warnings[?(@ =~ /.*very large.*/)]").exists());
    }

    @Test
    void blankTextIs400() throws Exception {
        for (String body : List.of("{\"text\":\"\"}", "{\"text\":\"   \\n\\t \"}", "{}", "{\"text\":null}", "")) {
            mvc.perform(parse(body)).andExpect(status().isBadRequest()).andExpect(content().json("{\"error\":\"bad_request\"}", true));
        }
    }

    @Test
    void textOver2000CharactersIs400ButExactly2000IsFine() throws Exception {
        mvc.perform(parse("{\"text\":\"" + "a".repeat(2001) + "\"}")).andExpect(status().isBadRequest())
                .andExpect(content().json("{\"error\":\"bad_request\"}", true));
        mvc.perform(parse("{\"text\":\"" + "a".repeat(2000) + "\"}")).andExpect(status().isOk());
        mvc.perform(parse("{\"text\":\"  " + "a".repeat(2000) + "   \"}")).andExpect(status().isOk()); // the limit is measured after trimming
        mvc.perform(parse("{\"text\":\"" + "😀".repeat(2000) + "\"}")).andExpect(status().isOk()); // counted in characters, not UTF-16 halves
        mvc.perform(parse("{\"text\":\"" + "😀".repeat(2001) + "\"}")).andExpect(status().isBadRequest());
    }

    @Test
    void malformedOrWrongShapedJsonIs400() throws Exception {
        for (String body : List.of("{not json", "[1,2]", "{\"text\":[\"a\"]}", "{\"text\":{\"a\":1}}", "null")) {
            mvc.perform(parse(body)).andExpect(status().isBadRequest()).andExpect(content().json("{\"error\":\"bad_request\"}", true));
        }
    }

    @Test
    void noBodyAtAllIs400() throws Exception {
        mvc.perform(post("/api/logs/parse").header("Authorization", "Bearer t")).andExpect(status().isBadRequest());
        mvc.perform(post("/api/logs/parse").header("Authorization", "Bearer t").contentType(MediaType.TEXT_PLAIN).content("Emma napped"))
                .andExpect(status().isBadRequest()).andExpect(content().json("{\"error\":\"bad_request\"}", true));
    }

    @Test
    void withoutATokenIs401AndNothingIsRead() throws Exception {
        mvc.perform(post("/api/logs/parse").contentType(MediaType.APPLICATION_JSON).content("{\"text\":\"x\"}")).andExpect(status().isUnauthorized());
        verifyNoInteractions(lookup, reader);
    }

    @Test
    void aBadTokenIs401() throws Exception {
        when(verifier.verify("forged")).thenThrow(new InvalidTokenException("x"));

        mvc.perform(post("/api/logs/parse").header("Authorization", "Bearer forged").contentType(MediaType.APPLICATION_JSON).content("{\"text\":\"x\"}"))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(reader);
    }

    @Test
    void notAMemberIs403AndNothingIsRead() throws Exception {
        when(lookup.findFor("u1")).thenReturn(new LookupResult.NotAMember());

        mvc.perform(parse("{\"text\":\"Emma napped\"}")).andExpect(status().isForbidden()).andExpect(content().json("{\"error\":\"forbidden\"}", true));
        mvc.perform(parse("{\"text\":\"\"}")).andExpect(status().isForbidden()); // permission is decided before the input is looked at
        verifyNoInteractions(reader);
    }

    @Test
    void noOrganizationIs404() throws Exception {
        when(lookup.findFor("u1")).thenReturn(new LookupResult.NoOrganization());

        mvc.perform(parse("{\"text\":\"Emma napped\"}")).andExpect(status().isNotFound()).andExpect(content().json("{\"error\":\"no_organization\"}", true));
        verifyNoInteractions(reader);
    }

    @Test
    void whenThePermissionCheckCannotReachTheDatabaseTheAnswerIs503() throws Exception {
        when(lookup.findFor("u1")).thenThrow(new LookupUnavailableException("timeout", null));

        mvc.perform(parse("{\"text\":\"Emma napped\"}")).andExpect(status().isServiceUnavailable()).andExpect(content().json("{\"error\":\"unavailable\"}", true));
    }

    @Test
    void whenThePeopleCannotBeReadTheAnswerIs503NotForbiddenOrServerError() throws Exception {
        when(reader.readPeople(any())).thenThrow(new DataUnavailableException("timeout", null));

        mvc.perform(parse("{\"text\":\"Emma napped\"}")).andExpect(status().isServiceUnavailable()).andExpect(content().json("{\"error\":\"unavailable\"}", true));
    }

    @Test
    void onlyPostIsAllowed() throws Exception {
        mvc.perform(get("/api/logs/parse").header("Authorization", "Bearer t")).andExpect(status().isMethodNotAllowed());
    }
}
