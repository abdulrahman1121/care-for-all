package app.careforall.api.auth;

/** The token is missing a valid signature, is expired, was issued for another project, and so on. The caller should sign in again. */
public class InvalidTokenException extends Exception {
    public InvalidTokenException(String message) {
        super(message);
    }
}
