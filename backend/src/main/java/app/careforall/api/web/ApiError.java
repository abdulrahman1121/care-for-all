package app.careforall.api.web;

/** The JSON body of every error: a short code, never internal details. */
public record ApiError(String error) {}
