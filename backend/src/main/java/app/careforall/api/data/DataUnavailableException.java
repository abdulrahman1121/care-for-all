package app.careforall.api.data;

/** The database could not be read in time, so we do NOT know the answer. Maps to 503, never to 403 or 500. */
public class DataUnavailableException extends Exception {
    public DataUnavailableException(String message, Throwable cause) {
        super(message, cause);
    }
}
