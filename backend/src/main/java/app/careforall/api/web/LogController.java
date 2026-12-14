package app.careforall.api.web;

import app.careforall.api.auth.AuthUser;
import app.careforall.api.data.DataUnavailableException;
import app.careforall.api.data.OrgDataReader;
import app.careforall.api.data.PeopleRead;
import app.careforall.api.logs.Interpretation;
import app.careforall.api.logs.LogInterpreter;
import app.careforall.api.logs.ParseRequest;
import app.careforall.api.logs.ParseResponse;
import app.careforall.api.org.LookupUnavailableException;
import java.util.ArrayList;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class LogController {

    static final int MAX_TEXT_CHARS = 2000;

    private final MemberResolver members;
    private final OrgDataReader reader;
    private final LogInterpreter interpreter;

    public LogController(MemberResolver members, OrgDataReader reader, LogInterpreter interpreter) {
        this.members = members;
        this.reader = reader;
        this.interpreter = interpreter;
    }

    /**
     * Proposes structured log entries from a free-text note. Saves nothing: staff confirm each entry in the browser.
     * Order: who you are (401), whether you belong to an organization (404/403), then the input (400), then the data (503).
     */
    @PostMapping("/api/logs/parse")
    public ParseResponse parse(@AuthenticationPrincipal AuthUser user, @RequestBody(required = false) ParseRequest body)
            throws LookupUnavailableException, DataUnavailableException {
        String orgId = members.orgIdFor(user.uid());

        String text = body == null || body.text() == null ? "" : body.text().strip();
        if (text.isEmpty() || text.codePointCount(0, text.length()) > MAX_TEXT_CHARS) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "bad_request");
        }

        PeopleRead people = reader.readPeople(orgId);
        Interpretation result = interpreter.interpret(text, people.people());

        List<String> warnings = new ArrayList<>(result.warnings());
        if (people.truncated()) {
            warnings.add("Your roster is very large, so only part of it was used to match names.");
        }
        return new ParseResponse(result.entries(), warnings, people.truncated());
    }
}
