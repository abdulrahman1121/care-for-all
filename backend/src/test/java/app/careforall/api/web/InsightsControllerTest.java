package app.careforall.api.web;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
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
import app.careforall.api.data.CheckInEvent;
import app.careforall.api.data.CheckInsRead;
import app.careforall.api.data.DataUnavailableException;
import app.careforall.api.data.LogsRead;
import app.careforall.api.data.OrgDataReader;
import app.careforall.api.data.PeopleRead;
import app.careforall.api.data.PersonRef;
import app.careforall.api.insights.PatternConfig;
import app.careforall.api.insights.PatternDetector;
import app.careforall.api.org.LookupResult;
import app.careforall.api.org.LookupUnavailableException;
import app.careforall.api.org.OrganizationLookup;
import app.careforall.api.org.OrganizationView;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(InsightsController.class)
@Import({SecurityConfig.class, MemberResolver.class, InsightsControllerTest.Fixed.class})
@EnableConfigurationProperties(AppProperties.class)
class InsightsControllerTest {

    static final Instant NOW = Instant.parse("2026-12-14T12:00:00Z");

    @TestConfiguration
    static class Fixed {
        @Bean
        Clock clock() {
            return Clock.fixed(NOW, ZoneOffset.UTC);
        }

        @Bean
        PatternDetector detector() {
            return new PatternDetector(PatternConfig.defaults());
        }
    }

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
        when(reader.readLogs(any(), any(), any())).thenReturn(new LogsRead(List.of(), false, 0));
        when(reader.readCheckIns(any(), any(), any())).thenReturn(new CheckInsRead(List.of(), false, 0));
    }

    @Test
    void aMemberGetsTheEnvelopeWithTheDisclaimer() throws Exception {
        mvc.perform(get("/api/insights").header("Authorization", "Bearer t"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.generatedAt").value("2026-12-14T12:00:00Z"))
                .andExpect(jsonPath("$.timezone").value("UTC"))
                .andExpect(jsonPath("$.disclaimer").value("These are observations from your own logs, not diagnoses or conclusions."))
                .andExpect(jsonPath("$.coverage.peopleConsidered").value(1))
                .andExpect(jsonPath("$.coverage.peopleWithEnoughHistory").value(0))
                .andExpect(jsonPath("$.truncated").value(false))
                .andExpect(jsonPath("$.skippedDocuments").value(0))
                .andExpect(jsonPath("$.observations.length()").value(0));
    }

    @Test
    void observationsAreReturnedWithEvidenceAndTheReadWindowIs42Days() throws Exception {
        List<CheckInEvent> events = new ArrayList<>();
        for (int d = 7; d < 27; d++) events.add(new CheckInEvent("p1", "in", NOW.minusSeconds(86400L * d)));
        when(reader.readCheckIns(any(), any(), any())).thenReturn(new CheckInsRead(events, false, 0));

        mvc.perform(get("/api/insights?tz=America/Los_Angeles").header("Authorization", "Bearer t"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.timezone").value("America/Los_Angeles"))
                .andExpect(jsonPath("$.observations.length()").value(1))
                .andExpect(jsonPath("$.observations[0].kind").value("attendance_drop"))
                .andExpect(jsonPath("$.observations[0].personName").value("Emma H."))
                .andExpect(jsonPath("$.observations[0].evidence.recentDaysWithCheckIn").value(0))
                .andExpect(jsonPath("$.observations[0].windowEnd").value("2026-12-14T12:00:00Z"))
                .andExpect(jsonPath("$.coverage.peopleWithEnoughHistory").value(1));

        verify(reader).readLogs("org1", NOW.minusSeconds(42L * 86400), NOW);
        verify(reader).readCheckIns("org1", NOW.minusSeconds(42L * 86400), NOW);
    }

    @Test
    void truncationAndSkippedDocumentsFromEveryReadAreReported() throws Exception {
        when(reader.readPeople("org1")).thenReturn(new PeopleRead(List.of(), false, 1));
        when(reader.readLogs(any(), any(), any())).thenReturn(new LogsRead(List.of(), true, 2));
        when(reader.readCheckIns(any(), any(), any())).thenReturn(new CheckInsRead(List.of(), false, 4));

        mvc.perform(get("/api/insights").header("Authorization", "Bearer t"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.truncated").value(true))
                .andExpect(jsonPath("$.skippedDocuments").value(7));
    }

    @Test
    void truncationOfAnySingleSourceIsReported() throws Exception {
        when(reader.readPeople("org1")).thenReturn(new PeopleRead(List.of(), true, 0));
        mvc.perform(get("/api/insights").header("Authorization", "Bearer t")).andExpect(jsonPath("$.truncated").value(true));

        signedInMember();
        when(reader.readCheckIns(any(), any(), any())).thenReturn(new CheckInsRead(List.of(), true, 0));
        mvc.perform(get("/api/insights").header("Authorization", "Bearer t")).andExpect(jsonPath("$.truncated").value(true));

        signedInMember();
        when(reader.readLogs(any(), any(), any())).thenReturn(new LogsRead(List.of(), true, 0));
        mvc.perform(get("/api/insights").header("Authorization", "Bearer t")).andExpect(jsonPath("$.truncated").value(true));
    }

    @Test
    void eventsTheDetectorCannotUseAreCountedAsSkipped() throws Exception {
        when(reader.readLogs(any(), any(), any())).thenReturn(new LogsRead(java.util.Arrays.asList(null, new app.careforall.api.data.LogEvent("p1", null, "concern", null, NOW)), false, 1));

        mvc.perform(get("/api/insights").header("Authorization", "Bearer t"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.skippedDocuments").value(3)); // 1 from the reader + 2 the detector could not use
    }

    @Test
    void theOrganizationComesFromTheLookupNeverFromTheRequest() throws Exception {
        mvc.perform(get("/api/insights?orgId=evil&uid=u2").header("Authorization", "Bearer t").header("X-Org-Id", "evil")).andExpect(status().isOk());

        verify(lookup).findFor("u1");
        verify(reader).readPeople("org1");
        verify(reader, never()).readPeople("evil");
    }

    @Test
    void anInvalidTimeZoneIs400() throws Exception {
        for (String tz : List.of("Mars/Base", "", "+01:00", "UTC+1", "../../etc/passwd", "America/Los_Angele", "a".repeat(100), "%20", "Z", "GMT+8")) {
            mvc.perform(get("/api/insights").param("tz", tz).header("Authorization", "Bearer t"))
                    .andExpect(status().isBadRequest())
                    .andExpect(content().json("{\"error\":\"bad_request\"}", true));
        }
        verify(reader, never()).readLogs(any(), any(), any());
    }

    @Test
    void validRegionNamesAreAccepted() throws Exception {
        for (String tz : List.of("UTC", "Europe/London", "Asia/Kolkata", "Pacific/Auckland", "Etc/GMT+5")) {
            mvc.perform(get("/api/insights").param("tz", tz).header("Authorization", "Bearer t"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.timezone").value(tz));
        }
    }

    @Test
    void withoutATokenIs401AndNothingIsRead() throws Exception {
        mvc.perform(get("/api/insights")).andExpect(status().isUnauthorized());
        verifyNoInteractions(lookup, reader);
    }

    @Test
    void aBadTokenIs401() throws Exception {
        when(verifier.verify("forged")).thenThrow(new InvalidTokenException("x"));
        mvc.perform(get("/api/insights").header("Authorization", "Bearer forged")).andExpect(status().isUnauthorized());
        verifyNoInteractions(reader);
    }

    @Test
    void notAMemberIs403EvenWithABadTimeZone() throws Exception {
        when(lookup.findFor("u1")).thenReturn(new LookupResult.NotAMember());

        mvc.perform(get("/api/insights").header("Authorization", "Bearer t")).andExpect(status().isForbidden())
                .andExpect(content().json("{\"error\":\"forbidden\"}", true));
        mvc.perform(get("/api/insights?tz=Mars/Base").header("Authorization", "Bearer t")).andExpect(status().isForbidden());
        verifyNoInteractions(reader);
    }

    @Test
    void noOrganizationIs404() throws Exception {
        when(lookup.findFor("u1")).thenReturn(new LookupResult.NoOrganization());

        mvc.perform(get("/api/insights").header("Authorization", "Bearer t")).andExpect(status().isNotFound())
                .andExpect(content().json("{\"error\":\"no_organization\"}", true));
        verifyNoInteractions(reader);
    }

    @Test
    void whenThePermissionCheckCannotReachTheDatabaseTheAnswerIs503() throws Exception {
        when(lookup.findFor("u1")).thenThrow(new LookupUnavailableException("timeout", null));

        mvc.perform(get("/api/insights").header("Authorization", "Bearer t")).andExpect(status().isServiceUnavailable())
                .andExpect(content().json("{\"error\":\"unavailable\"}", true));
    }

    @Test
    void whenThePeopleReadFailsTheAnswerIs503() throws Exception {
        when(reader.readPeople(any())).thenThrow(new DataUnavailableException("timeout", null));
        mvc.perform(get("/api/insights").header("Authorization", "Bearer t")).andExpect(status().isServiceUnavailable())
                .andExpect(content().json("{\"error\":\"unavailable\"}", true));
    }

    @Test
    void whenTheLogsReadFailsTheAnswerIs503NeverAPartialResult() throws Exception {
        when(reader.readLogs(any(), any(), any())).thenThrow(new DataUnavailableException("timeout", null));
        mvc.perform(get("/api/insights").header("Authorization", "Bearer t")).andExpect(status().isServiceUnavailable())
                .andExpect(content().json("{\"error\":\"unavailable\"}", true));
    }

    @Test
    void whenTheCheckInsReadFailsTheAnswerIs503NeverAPartialResult() throws Exception {
        when(reader.readCheckIns(any(), any(), any())).thenThrow(new DataUnavailableException("timeout", null));
        mvc.perform(get("/api/insights").header("Authorization", "Bearer t")).andExpect(status().isServiceUnavailable())
                .andExpect(content().json("{\"error\":\"unavailable\"}", true));
    }

    @Test
    void onlyGetIsAllowed() throws Exception {
        mvc.perform(post("/api/insights").header("Authorization", "Bearer t")).andExpect(status().isMethodNotAllowed());
    }
}
