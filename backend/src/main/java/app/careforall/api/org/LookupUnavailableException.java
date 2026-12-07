package app.careforall.api.org;

/** The database could not be reached in time, so we do NOT know the answer. Never treat this as "not a member". */
public class LookupUnavailableException extends Exception {
    public LookupUnavailableException(String message, Throwable cause) {
        super(message, cause);
    }
}
