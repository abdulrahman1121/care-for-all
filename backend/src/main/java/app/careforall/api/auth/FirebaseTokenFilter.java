package app.careforall.api.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Runs on every request before the controllers. If the request carries "Authorization: Bearer <token>",
 * it checks the token and records who is calling; if the token is bad it stops the request right here.
 */
public class FirebaseTokenFilter extends OncePerRequestFilter {

    private static final String BEARER = "Bearer ";

    private final TokenVerifier verifier;

    public FirebaseTokenFilter(TokenVerifier verifier) {
        this.verifier = verifier;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String header = request.getHeader(HttpHeaders.AUTHORIZATION);

        // No credentials at all: carry on unauthenticated. Spring Security then allows public pages
        // and answers 401 for protected ones.
        if (header == null || !header.startsWith(BEARER)) {
            chain.doFilter(request, response);
            return;
        }

        try {
            AuthUser user = verifier.verify(header.substring(BEARER.length()).trim());
            SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(user, null, List.of()));
        } catch (InvalidTokenException e) {
            // A token was sent but is not valid: 401, with the same generic body whatever the reason,
            // so the response never helps someone who is guessing.
            reject(response, HttpServletResponse.SC_UNAUTHORIZED, "invalid_token");
            return;
        } catch (TokenVerifierUnavailableException e) {
            // We could not check it right now. 503, not 401: the app must retry later, not sign the person out.
            reject(response, HttpServletResponse.SC_SERVICE_UNAVAILABLE, "unavailable");
            return;
        }

        chain.doFilter(request, response);
    }

    private static void reject(HttpServletResponse response, int status, String error) throws IOException {
        SecurityContextHolder.clearContext();
        response.setStatus(status);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.getWriter().write("{\"error\":\"" + error + "\"}");
    }
}
