package app.careforall.api.data;

import java.util.Locale;

/** The few facts about a person that the backend uses. Birth dates and contact details are never read. */
public record PersonRef(String id, String firstName, String lastName) {

    /** "Emma H." style name: first name plus the last initial. Never the full last name. */
    public String displayName() {
        String last = lastName == null ? "" : lastName.strip();
        if (last.isEmpty()) {
            return firstName.strip();
        }
        int initial = last.codePointAt(0);
        return firstName.strip() + " " + new String(Character.toChars(initial)).toUpperCase(Locale.ROOT) + ".";
    }
}
