package app.careforall.api.logs;

import app.careforall.api.data.PersonRef;
import java.util.List;

/**
 * Turns a free-text note into PROPOSED structured entries. Nothing is saved: staff confirm in the browser.
 * The first implementation is rule-based and deterministic; a language-model version can be dropped in behind this
 * interface later without touching the controller.
 */
public interface LogInterpreter {
    Interpretation interpret(String text, List<PersonRef> roster);
}
