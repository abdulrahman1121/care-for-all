package app.careforall.api.web;

import org.springframework.http.HttpStatus;

/** Thrown inside a controller to answer with a status and a short error code (see ApiExceptionHandler). */
public class ApiException extends RuntimeException {
    private final HttpStatus status;
    private final String code;

    public ApiException(HttpStatus status, String code) {
        super(code);
        this.status = status;
        this.code = code;
    }

    public HttpStatus status() {
        return status;
    }

    public String code() {
        return code;
    }
}
