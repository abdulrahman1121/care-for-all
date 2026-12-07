package app.careforall.api.auth;

/**
 * We could not CHECK the token right now (for example Google's signing keys could not be fetched).
 * That says nothing about the token itself, so the answer is "try again later", never "sign in again".
 */
public class TokenVerifierUnavailableException extends Exception {
    public TokenVerifierUnavailableException(String message, Throwable cause) {
        super(message, cause);
    }
}
