package app.careforall.api.auth;

/** Who is calling: the Firebase user id from a verified sign-in token. */
public record AuthUser(String uid) {}
