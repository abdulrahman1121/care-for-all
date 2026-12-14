package app.careforall.api.web;

import app.careforall.api.data.DataUnavailableException;
import app.careforall.api.org.LookupUnavailableException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** One place that turns failures into the short JSON errors every endpoint uses. Never includes internal details. */
@RestControllerAdvice
public class ApiExceptionHandler {

    @ExceptionHandler(ApiException.class)
    ResponseEntity<ApiError> api(ApiException e) {
        return ResponseEntity.status(e.status()).body(new ApiError(e.code()));
    }

    // We could not look, so we do not know the answer: 503 so the app can retry. Never 403 or 500 for this.
    @ExceptionHandler({DataUnavailableException.class, LookupUnavailableException.class})
    ResponseEntity<ApiError> unavailable() {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(new ApiError("unavailable"));
    }

    // Malformed JSON, a wrong-shaped body, or a body that is not JSON at all.
    @ExceptionHandler({HttpMessageNotReadableException.class, HttpMediaTypeNotSupportedException.class})
    ResponseEntity<ApiError> unreadable() {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(new ApiError("bad_request"));
    }
}
