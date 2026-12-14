package app.careforall.api.logs;

import app.careforall.api.data.PersonRef;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Component;

/**
 * A deterministic, rule-based interpreter: no AI call, no network, no randomness. The same note and roster always give
 * the same proposal, and every rule below can be read and tested on its own.
 *
 * <p>How it works: (1) the text is cleaned and cut into clauses at . ! ? ; and line breaks; (2) each clause is cut into
 * word tokens (lower-cased, accents and apostrophes removed, for matching only); (3) roster names are looked up as
 * whole-word token sequences, never fuzzily; (4) keyword tables decide the categories, and per-category rules decide
 * the tone; (5) naps get a duration.
 *
 * <p>Safety: no regular expression is ever built from user or child text (names are compared as token lists), so odd
 * names like "Jo(e" or "A.B" cannot break matching and there is no backtracking to blow up. Work is linear in the text
 * plus a small bounded cost per token, and processing stops once the entry cap is reached.
 */
@Component
public class RuleBasedLogInterpreter implements LogInterpreter {

    static final int MAX_ENTRIES = 40;
    static final int MAX_DETAIL_CHARS = 300;
    static final int MAX_NAP_MINUTES = 600;
    /** "didn't cry", "no fever": a negator up to this many words before a concern word cancels it. */
    static final int NEGATION_WINDOW = 3;
    static final int MAX_WARNINGS = 20;
    static final int MAX_WARNING_NAME_CHARS = 30;
    static final String TOO_MANY_ENTRIES = "too many entries, split your note";

    enum Category {
        MEAL("meal"), NAP("nap"), MOOD("mood"), HEALTH("health"), INCIDENT("incident"), ACTIVITY("activity"), NOTE("note");

        final String wire;

        Category(String wire) {
            this.wire = wire;
        }
    }

    // ---------------------------------------------------------------- keyword tables (named constants)

    static final Set<String> MEAL_WORDS = Set.of("ate", "eat", "eats", "eating", "eaten", "lunch", "snack", "snacks", "breakfast", "dinner",
            "bottle", "drank", "drink", "drinks", "drinking", "food", "meal", "fed", "milk", "hungry", "appetite");
    static final Set<String> NAP_WORDS = Set.of("nap", "naps", "napped", "napping", "slept", "sleep", "sleeps", "sleeping", "rest", "rested",
            "resting", "woke", "woken", "asleep", "snooze");
    static final Set<String> MOOD_WORDS = Set.of("happy", "upset", "cried", "cry", "cries", "crying", "fussy", "tantrum", "tantrums", "sad",
            "clingy", "angry", "calm", "smiled", "smile", "smiling", "giggled", "laughed", "grumpy", "cranky", "whining", "whined", "meltdown",
            "excited", "cheerful", "unhappy", "mood", "anxious", "screamed", "screaming");
    static final Set<String> HEALTH_WORDS = Set.of("fever", "cough", "coughed", "coughing", "vomit", "vomited", "vomiting", "rash", "diarrhea",
            "diarrhoea", "sick", "headache", "sore", "temperature", "unwell", "stomachache", "earache", "sneezing", "sneezed", "congested");
    static final Set<String> INCIDENT_WORDS = Set.of("fell", "fall", "falls", "falling", "bump", "bumped", "bumps", "scrape", "scraped", "bruise",
            "bruised", "hurt", "bit", "bitten", "scratched", "scratch", "hit", "hits", "pushed", "injured", "cut");
    static final Set<String> ACTIVITY_WORDS = Set.of("played", "play", "plays", "playing", "painted", "paint", "painting", "drew", "draw",
            "drawing", "read", "reading", "story", "stories", "puzzle", "puzzles", "outside", "music", "art", "blocks", "walk", "walked", "walking",
            "sang", "singing", "song", "danced", "dance", "craft", "crafts", "playground", "garden", "sand", "playdough");

    static final List<List<String>> MEAL_PHRASES = List.of(List.of("refused", "food"));
    static final List<List<String>> NAP_PHRASES = List.of(List.of("fell", "asleep"), List.of("fall", "asleep"), List.of("went", "down", "for"));
    static final List<List<String>> HEALTH_PHRASES = List.of(List.of("threw", "up"), List.of("runny", "nose"), List.of("tummy", "ache"),
            List.of("sore", "throat"));

    /** Words that cancel a concern word that follows them within NEGATION_WINDOW words (apostrophes are removed before matching). */
    static final Set<String> NEGATORS = Set.of("no", "not", "never", "without", "none", "nor", "didnt", "dont", "doesnt", "wasnt", "isnt", "wont",
            "wouldnt", "cant", "couldnt", "hasnt", "havent", "hadnt", "neither", "nothing");
    /** Words that end the look-back for a negator: "no fever but cough" still reports the cough. */
    static final Set<String> NEGATION_BREAKERS = Set.of("but", "however", "though", "although", "yet", "except");

    // --- concern
    static final Set<String> MEAL_CONCERN_WORDS = Set.of("refused", "refuse", "refusing", "refuses", "barely", "hardly", "skipped", "spat");
    static final int MEAL_CONCERN_WORD_DISTANCE = 2; // "barely ate", "refused lunch": next to a meal word
    static final List<List<String>> MEAL_CONCERN_PHRASES = List.of(List.of("ate", "little"), List.of("eat", "little"), List.of("ate", "nothing"),
            List.of("eat", "nothing"), List.of("not", "hungry"), List.of("didnt", "eat"), List.of("wouldnt", "eat"), List.of("wont", "eat"),
            List.of("not", "eat"), List.of("not", "eating"), List.of("no", "appetite"), List.of("didnt", "finish"), List.of("not", "finish"),
            List.of("didnt", "touch"), List.of("not", "touch"));
    static final Set<String> NAP_CONCERN_WORDS = Set.of("refused", "refuse", "refusing", "refuses", "barely", "hardly", "badly", "poorly",
            "restless", "skipped");
    static final int NAP_CONCERN_WORD_DISTANCE = 2;
    static final List<List<String>> NAP_CONCERN_PHRASES = List.of(List.of("didnt", "nap"), List.of("didnt", "sleep"), List.of("wouldnt", "sleep"),
            List.of("wouldnt", "nap"), List.of("wont", "nap"), List.of("wont", "sleep"), List.of("not", "sleep"), List.of("not", "nap"));
    static final Set<String> MOOD_CONCERN_WORDS = Set.of("upset", "cried", "cry", "cries", "crying", "fussy", "tantrum", "tantrums", "sad", "clingy",
            "angry", "grumpy", "cranky", "whining", "whined", "meltdown", "unhappy", "anxious", "screamed", "screaming");
    static final List<List<String>> MOOD_CONCERN_PHRASES = List.of(List.of("not", "happy"), List.of("wasnt", "happy"), List.of("not", "calm"));
    /** Every health word except "temperature" on its own (a normal reading is not a concern). */
    static final Set<String> HEALTH_CONCERN_WORDS = Set.of("fever", "cough", "coughed", "coughing", "vomit", "vomited", "vomiting", "rash",
            "diarrhea", "diarrhoea", "sick", "headache", "sore", "unwell", "stomachache", "earache", "sneezing", "sneezed", "congested");
    static final List<List<String>> HEALTH_CONCERN_PHRASES = List.of(List.of("threw", "up"), List.of("runny", "nose"), List.of("tummy", "ache"),
            List.of("sore", "throat"), List.of("high", "temperature"));

    // --- positive
    static final Set<String> MEAL_POSITIVE_WORDS = Set.of("all", "everything", "well", "whole", "lot", "finished", "enjoyed", "loved");
    static final int MEAL_POSITIVE_DISTANCE = 3; // "ate all her lunch"
    static final Set<String> NAP_POSITIVE_WORDS = Set.of("well", "soundly", "peacefully", "great", "good", "deeply", "nicely");
    static final int NAP_POSITIVE_DISTANCE = 2;
    static final Set<String> MOOD_POSITIVE_WORDS = Set.of("happy", "smiled", "smile", "smiling", "calm", "giggled", "laughed", "cheerful", "excited");
    static final Set<String> ACTIVITY_POSITIVE_WORDS = Set.of("loved", "enjoyed", "happily", "great", "fun", "well");
    static final int ACTIVITY_POSITIVE_DISTANCE = 3;

    // --- duration
    static final Set<String> MINUTE_UNITS = Set.of("minute", "minutes", "min", "mins", "m");
    static final Set<String> HOUR_UNITS = Set.of("hour", "hours", "hr", "hrs", "h");
    static final Map<String, Double> NUMBER_WORDS = Map.of("one", 1.0, "two", 2.0, "three", 3.0, "four", 4.0, "five", 5.0, "six", 6.0);

    // --- names
    static final Set<String> PRONOUNS = Set.of("he", "she", "they", "his", "her", "their", "him", "them", "hers", "theirs");
    /** Capitalised first words that are NOT names, so "Today she napped" is not reported as an unknown child called Today. */
    static final Set<String> NOT_NAMES = Set.of("the", "a", "an", "and", "but", "so", "then", "today", "yesterday", "tomorrow", "this", "that",
            "these", "those", "after", "before", "later", "during", "at", "in", "on", "with", "while", "when", "once", "also", "very", "really",
            "all", "both", "some", "no", "not", "never", "just", "still", "even", "maybe", "great", "good", "nice", "lovely", "super", "had", "was",
            "were", "is", "has", "did", "didnt", "now", "first", "next", "finally", "mostly", "overall", "wonderful", "poor", "little", "big",
            "such", "what", "well", "oh", "yes", "hello", "note", "update", "please", "thanks", "i", "we", "you", "it", "my", "our", "your", "for",
            "to", "of", "from", "by", "as", "if", "or", "there", "here", "morning", "afternoon", "evening", "tonight", "everyone", "everything",
            "nothing", "something", "another", "other", "one", "two", "three", "four", "five", "six");
    static final Set<String> NAME_CONNECTORS = Set.of("and");
    static final Set<String> BIT_QUANTIFIERS = Set.of("a", "little", "quite", "whole", "every", "tiny", "bit");

    private static final Map<Category, Set<String>> WORDS = new EnumMap<>(Category.class);
    private static final Map<Category, List<List<String>>> PHRASES = new EnumMap<>(Category.class);
    private static final Set<String> ALL_KEYWORDS = new HashSet<>();

    static {
        WORDS.put(Category.MEAL, MEAL_WORDS);
        WORDS.put(Category.NAP, NAP_WORDS);
        WORDS.put(Category.MOOD, MOOD_WORDS);
        WORDS.put(Category.HEALTH, HEALTH_WORDS);
        WORDS.put(Category.INCIDENT, INCIDENT_WORDS);
        WORDS.put(Category.ACTIVITY, ACTIVITY_WORDS);
        PHRASES.put(Category.MEAL, MEAL_PHRASES);
        PHRASES.put(Category.NAP, NAP_PHRASES);
        PHRASES.put(Category.HEALTH, HEALTH_PHRASES);
        WORDS.values().forEach(ALL_KEYWORDS::addAll);
        ALL_KEYWORDS.addAll(PRONOUNS);
    }

    private static final List<Category> ORDER = List.of(Category.MEAL, Category.NAP, Category.MOOD, Category.HEALTH, Category.INCIDENT, Category.ACTIVITY);

    // ---------------------------------------------------------------- text pieces

    /** A word. raw is what was typed; norm is for matching only (lower case, no accents, no apostrophes). */
    record Token(String raw, String norm, boolean capitalized) {
        boolean singleUpperLetter() {
            return capitalized && raw.codePointCount(0, raw.length()) == 1;
        }
    }

    /** Who a clause is about: a person, an ambiguous name (candidates), or nobody known (both empty). */
    record Subject(String personId, String personName, List<Candidate> candidates) {
        static final Subject NOBODY = new Subject(null, null, List.of());
    }

    private record RosterEntry(PersonRef person, List<String> first, List<String> last, String initial) {}

    private record Roster(Map<String, List<RosterEntry>> byFirstToken) {}

    private record NameScan(List<Subject> subjects, boolean[] covered) {}

    // ---------------------------------------------------------------- entry point

    @Override
    public Interpretation interpret(String text, List<PersonRef> people) {
        Set<String> warnings = new LinkedHashSet<>();
        List<ProposedEntry> entries = new ArrayList<>();
        Roster roster = buildRoster(people == null ? List.of() : people);
        if (roster.byFirstToken.isEmpty()) {
            warnings.add("There are no children on your roster to match names against.");
        }

        List<Subject> current = List.of(); // the previous clause's subjects, inherited by clauses that name nobody
        boolean tooMany = false;
        outer:
        for (String clauseText : splitClauses(sanitize(text))) {
            List<Token> tokens = tokenize(clauseText);
            if (tokens.isEmpty()) {
                continue;
            }
            NameScan scan = scanNames(tokens, roster);
            List<Category> categories = categoriesOf(tokens);

            List<Subject> subjects;
            if (!scan.subjects.isEmpty()) {
                subjects = scan.subjects;
                if (onlyNames(tokens, scan.covered)) { // "Emma H." on its own: it says who, not what
                    current = subjects;
                    continue;
                }
            } else {
                Token unknown = unknownName(tokens, categories);
                if (unknown != null) {
                    warnings.add("\"" + clip(unknown.raw, MAX_WARNING_NAME_CHARS) + "\" does not match anyone on your roster, so no child was chosen.");
                    subjects = List.of(Subject.NOBODY);
                } else if (!current.isEmpty()) {
                    subjects = current;
                } else {
                    subjects = List.of(Subject.NOBODY);
                }
            }
            current = subjects;

            String source = clauseText.strip();
            String detail = clip(source, MAX_DETAIL_CHARS);
            List<Category> toEmit = categories.isEmpty() ? List.of(Category.NOTE) : categories;
            for (Subject subject : subjects) {
                for (Category category : toEmit) {
                    if (entries.size() >= MAX_ENTRIES) {
                        tooMany = true;
                        break outer;
                    }
                    entries.add(new ProposedEntry(source, subject.personId, subject.personName, subject.candidates, category.wire,
                            category == Category.NOTE ? "neutral" : tone(category, tokens),
                            category == Category.NAP ? napMinutes(tokens) : null, detail));
                }
            }
        }

        if (tooMany) {
            warnings.add(TOO_MANY_ENTRIES);
        }
        if (entries.stream().anyMatch(e -> e.personId() == null && e.candidates().isEmpty())) {
            warnings.add("Some entries are not linked to a child. Choose a child for them before saving.");
        }
        if (entries.stream().anyMatch(e -> !e.candidates().isEmpty())) {
            warnings.add("Some names match more than one child. Choose the right child before saving.");
        }
        List<String> limited = warnings.stream().limit(MAX_WARNINGS).toList();
        return new Interpretation(List.copyOf(entries), limited);
    }

    // ---------------------------------------------------------------- cleaning and splitting

    /** Control characters become spaces (a NUL must never travel further) and a lone half of a surrogate pair becomes U+FFFD. */
    static String sanitize(String text) {
        if (text == null) {
            return "";
        }
        StringBuilder out = new StringBuilder(text.length());
        text.codePoints().forEach(cp -> {
            if (cp == '\n' || cp == '\r' || cp == '\t') {
                out.appendCodePoint(cp);
            } else if (cp == 0x2028 || cp == 0x2029) {
                out.append('\n');
            } else if (Character.isISOControl(cp)) {
                out.append(' ');
            } else if (cp >= 0xD800 && cp <= 0xDFFF) {
                out.append('�'); // codePoints() yields an unpaired surrogate as itself
            } else {
                out.appendCodePoint(cp);
            }
        });
        return out.toString();
    }

    /**
     * Clauses end at ! ? ; line breaks and a full stop followed by a space or the end. A full stop inside a word ("1.5 hours",
     * a child called "A.B") is NOT a boundary.
     */
    static List<String> splitClauses(String text) {
        List<String> clauses = new ArrayList<>();
        int start = 0;
        int i = 0;
        int n = text.length();
        while (i < n) {
            int cp = text.codePointAt(i);
            int width = Character.charCount(cp);
            if (isBoundary(text, i, cp, width)) {
                addClause(clauses, text.substring(start, i));
                start = i + width;
            }
            i += width;
        }
        addClause(clauses, text.substring(start));
        return clauses;
    }

    private static boolean isBoundary(String text, int i, int cp, int width) {
        switch (cp) {
            case '!', '?', ';', '\n', '\r', '。', '！', '？', '؟', '；', '…':
                return true;
            case '.':
                if (i + width >= text.length()) {
                    return true;
                }
                int next = text.codePointAt(i + width);
                return Character.isWhitespace(next) || next == '.';
            default:
                return false;
        }
    }

    private static void addClause(List<String> clauses, String clause) {
        if (!clause.isBlank()) {
            clauses.add(clause);
        }
    }

    /** Words are runs of letters and digits; an apostrophe inside a word and a decimal point between digits stay in it. */
    static List<Token> tokenize(String s) {
        List<Token> tokens = new ArrayList<>();
        int n = s.length();
        int start = -1;
        int i = 0;
        while (i < n) {
            int cp = s.codePointAt(i);
            int width = Character.charCount(cp);
            boolean inWord;
            if (Character.isLetterOrDigit(cp)) {
                inWord = true;
            } else if (start >= 0 && isMark(cp)) {
                inWord = true; // accents typed as separate combining characters
            } else if (start >= 0 && isApostrophe(cp) && i + width < n && Character.isLetter(s.codePointAt(i + width))) {
                inWord = true;
            } else {
                inWord = start >= 0 && cp == '.' && isAsciiDigit(s.charAt(i - 1)) && i + 1 < n && isAsciiDigit(s.charAt(i + 1));
            }
            if (inWord) {
                if (start < 0) {
                    start = i;
                }
            } else if (start >= 0) {
                addToken(tokens, s.substring(start, i));
                start = -1;
            }
            i += width;
        }
        if (start >= 0) {
            addToken(tokens, s.substring(start));
        }
        return tokens;
    }

    private static void addToken(List<Token> tokens, String raw) {
        String norm = normalize(raw);
        if (!norm.isEmpty()) {
            int first = raw.codePointAt(0);
            tokens.add(new Token(raw, norm, Character.isUpperCase(first) || Character.isTitleCase(first)));
        }
    }

    /** Lower case, then split accents off letters and drop them, and drop apostrophes: "Zoë" matches "zoe", "didn't" is "didnt". */
    static String normalize(String raw) {
        String decomposed = Normalizer.normalize(raw.toLowerCase(Locale.ROOT), Normalizer.Form.NFD);
        StringBuilder out = new StringBuilder(decomposed.length());
        decomposed.codePoints().forEach(cp -> {
            if (!isMark(cp) && !isApostrophe(cp)) {
                out.appendCodePoint(cp);
            }
        });
        return out.toString();
    }

    private static boolean isMark(int cp) {
        int type = Character.getType(cp);
        return type == Character.NON_SPACING_MARK || type == Character.ENCLOSING_MARK || type == Character.COMBINING_SPACING_MARK;
    }

    private static boolean isApostrophe(int cp) {
        return cp == '\'' || cp == '’' || cp == 'ʼ';
    }

    private static boolean isAsciiDigit(char c) {
        return c >= '0' && c <= '9';
    }

    /** Cuts to at most max characters (counted as whole code points, so an emoji is never split in half). */
    static String clip(String s, int max) {
        if (s.codePointCount(0, s.length()) <= max) {
            return s;
        }
        return s.substring(0, s.offsetByCodePoints(0, max));
    }

    // ---------------------------------------------------------------- names

    private static Roster buildRoster(List<PersonRef> people) {
        Map<String, List<RosterEntry>> byFirstToken = new HashMap<>();
        Set<String> seen = new HashSet<>();
        for (PersonRef person : people) {
            if (person == null || person.id() == null || person.firstName() == null || !seen.add(person.id())) {
                continue;
            }
            List<String> first = tokenize(person.firstName()).stream().map(Token::norm).toList();
            if (first.isEmpty()) {
                continue; // a name with no letters can never be matched, and we never guess
            }
            List<String> last = person.lastName() == null ? List.of() : tokenize(person.lastName()).stream().map(Token::norm).toList();
            String initial = last.isEmpty() ? "" : new String(Character.toChars(last.get(0).codePointAt(0)));
            byFirstToken.computeIfAbsent(first.get(0), k -> new ArrayList<>()).add(new RosterEntry(person, first, last, initial));
        }
        return new Roster(byFirstToken);
    }

    private static boolean matchesAt(List<Token> tokens, int at, List<String> sequence) {
        if (sequence.isEmpty() || at + sequence.size() > tokens.size()) {
            return false;
        }
        for (int k = 0; k < sequence.size(); k++) {
            if (!tokens.get(at + k).norm.equals(sequence.get(k))) {
                return false;
            }
        }
        return true;
    }

    /**
     * Finds roster children in the clause. A first name matches only as whole words ("Emma", not "Emmanuel"). If several
     * children share it, a following last name ("Emma Hopper") or capital initial ("Emma H") picks one; otherwise the
     * result is ambiguous and lists all of them.
     */
    private static NameScan scanNames(List<Token> tokens, Roster roster) {
        List<Subject> subjects = new ArrayList<>();
        boolean[] covered = new boolean[tokens.size()];
        int i = 0;
        while (i < tokens.size()) {
            List<RosterEntry> starts = roster.byFirstToken.get(tokens.get(i).norm);
            if (starts == null) {
                i++;
                continue;
            }
            int longest = 0;
            List<RosterEntry> matched = new ArrayList<>();
            for (RosterEntry entry : starts) { // prefer "Mary Ann" over "Mary" when both are on the roster
                if (matchesAt(tokens, i, entry.first)) {
                    if (entry.first.size() > longest) {
                        longest = entry.first.size();
                        matched.clear();
                    }
                    if (entry.first.size() == longest) {
                        matched.add(entry);
                    }
                }
            }
            if (matched.isEmpty()) {
                i++;
                continue;
            }
            int afterFirst = i + longest;

            int longestLast = 0;
            List<RosterEntry> byLast = new ArrayList<>();
            for (RosterEntry entry : matched) {
                if (matchesAt(tokens, afterFirst, entry.last)) {
                    if (entry.last.size() > longestLast) {
                        longestLast = entry.last.size();
                        byLast.clear();
                    }
                    if (entry.last.size() == longestLast) {
                        byLast.add(entry);
                    }
                }
            }
            List<RosterEntry> chosen = matched;
            int consumed = 0;
            if (!byLast.isEmpty()) {
                chosen = byLast;
                consumed = longestLast;
            } else if (afterFirst < tokens.size() && tokens.get(afterFirst).singleUpperLetter()) {
                // Only a CAPITAL single letter counts as an initial, so "Emma a bit sad" is not "Emma A."
                String letter = tokens.get(afterFirst).norm;
                List<RosterEntry> byInitial = matched.stream().filter(e -> e.initial.equals(letter)).toList();
                if (!byInitial.isEmpty()) {
                    chosen = byInitial;
                    consumed = 1;
                }
            }

            Subject subject = chosen.size() == 1
                    ? new Subject(chosen.get(0).person.id(), chosen.get(0).person.displayName(), List.of())
                    : new Subject(null, null, chosen.stream().map(e -> new Candidate(e.person.id(), e.person.displayName())).toList());
            if (!subjects.contains(subject)) {
                subjects.add(subject);
            }
            int end = afterFirst + consumed;
            for (int k = i; k < end; k++) {
                covered[k] = true;
            }
            i = end;
        }
        return new NameScan(subjects, covered);
    }

    private static boolean onlyNames(List<Token> tokens, boolean[] covered) {
        for (int k = 0; k < tokens.size(); k++) {
            if (!covered[k] && !NAME_CONNECTORS.contains(tokens.get(k).norm)) {
                return false;
            }
        }
        return true;
    }

    /**
     * A clause that reads like "Zoe ate lunch" but names nobody on the roster. Deliberately narrow: only a capitalised
     * FIRST word of a clause that has a recognised category and is not a common opener, pronoun or keyword. This is a
     * heuristic for a helpful warning; it never links the entry to anyone.
     */
    private static Token unknownName(List<Token> tokens, List<Category> categories) {
        if (categories.isEmpty()) {
            return null;
        }
        Token first = tokens.get(0);
        String norm = first.norm;
        if (!first.capitalized || norm.codePointCount(0, norm.length()) < 2 || NOT_NAMES.contains(norm) || ALL_KEYWORDS.contains(norm)
                || Character.isDigit(norm.codePointAt(0))) {
            return null;
        }
        return first;
    }

    // ---------------------------------------------------------------- categories and tone

    private static List<Category> categoriesOf(List<Token> tokens) {
        List<Category> found = new ArrayList<>();
        for (Category category : ORDER) {
            if (hasKeyword(category, tokens)) {
                found.add(category);
            }
        }
        return found;
    }

    private static boolean hasKeyword(Category category, List<Token> tokens) {
        for (int i = 0; i < tokens.size(); i++) {
            if (isKeywordAt(category, tokens, i)) {
                return true;
            }
        }
        return hasPhrase(tokens, PHRASES.getOrDefault(category, List.of()), false);
    }

    /** Word lookup with the few known traps: "fell asleep" is a nap, "a bit sad" is not a bite, "the rest of lunch" is not a rest. */
    private static boolean isKeywordAt(Category category, List<Token> tokens, int i) {
        String word = tokens.get(i).norm;
        if (!WORDS.get(category).contains(word)) {
            return false;
        }
        String prev = i > 0 ? tokens.get(i - 1).norm : "";
        String next = i + 1 < tokens.size() ? tokens.get(i + 1).norm : "";
        if (category == Category.INCIDENT) {
            if ((word.equals("fell") || word.equals("fall") || word.equals("falls") || word.equals("falling")) && next.equals("asleep")) {
                return false;
            }
            if (word.equals("bit") && (BIT_QUANTIFIERS.contains(prev) || next.equals("of"))) {
                return false;
            }
        }
        if (category == Category.NAP && word.equals("rest") && (next.equals("of") || prev.equals("the"))) {
            return false;
        }
        return true;
    }

    /** concern beats positive beats neutral. Rules are per category, so "ate all her lunch but cried" is a positive meal AND a concerning mood. */
    private static String tone(Category category, List<Token> tokens) {
        if (isConcern(category, tokens)) {
            return "concern";
        }
        if (isPositive(category, tokens)) {
            return "positive";
        }
        return "neutral";
    }

    private static boolean isConcern(Category category, List<Token> t) {
        return switch (category) {
            case MEAL -> hasPhrase(t, MEAL_CONCERN_PHRASES, false)
                    || hasWordNear(t, MEAL_CONCERN_WORDS, MEAL_WORDS, MEAL_CONCERN_WORD_DISTANCE, true);
            case NAP -> hasPhrase(t, NAP_CONCERN_PHRASES, false)
                    || hasWordNear(t, NAP_CONCERN_WORDS, NAP_WORDS, NAP_CONCERN_WORD_DISTANCE, true);
            case MOOD -> hasPhrase(t, MOOD_CONCERN_PHRASES, false) || hasWord(t, MOOD_CONCERN_WORDS, true);
            case HEALTH -> hasWord(t, HEALTH_CONCERN_WORDS, true) || hasPhrase(t, HEALTH_CONCERN_PHRASES, true);
            case INCIDENT -> {
                for (int i = 0; i < t.size(); i++) {
                    if (isKeywordAt(Category.INCIDENT, t, i) && !negatedAt(t, i)) {
                        yield true;
                    }
                }
                yield false;
            }
            case ACTIVITY, NOTE -> false;
        };
    }

    private static boolean isPositive(Category category, List<Token> t) {
        return switch (category) {
            case MEAL -> hasWordNear(t, MEAL_POSITIVE_WORDS, MEAL_WORDS, MEAL_POSITIVE_DISTANCE, true);
            case NAP -> hasWordNear(t, NAP_POSITIVE_WORDS, NAP_WORDS, NAP_POSITIVE_DISTANCE, true);
            case MOOD -> hasWord(t, MOOD_POSITIVE_WORDS, true);
            case ACTIVITY -> hasWordNear(t, ACTIVITY_POSITIVE_WORDS, ACTIVITY_WORDS, ACTIVITY_POSITIVE_DISTANCE, true);
            case HEALTH, INCIDENT, NOTE -> false;
        };
    }

    /** True when one of up to NEGATION_WINDOW words before token i is a negator (and no "but"-like word comes in between). */
    private static boolean negatedAt(List<Token> t, int i) {
        for (int back = 1; back <= NEGATION_WINDOW && i - back >= 0; back++) {
            String word = t.get(i - back).norm;
            if (NEGATION_BREAKERS.contains(word)) {
                return false;
            }
            if (NEGATORS.contains(word)) {
                return true;
            }
        }
        return false;
    }

    private static boolean hasWord(List<Token> t, Set<String> words, boolean negatable) {
        for (int i = 0; i < t.size(); i++) {
            if (words.contains(t.get(i).norm) && !(negatable && negatedAt(t, i))) {
                return true;
            }
        }
        return false;
    }

    /** A target word within maxDistance words of an anchor word (either side). */
    private static boolean hasWordNear(List<Token> t, Set<String> targets, Set<String> anchors, int maxDistance, boolean negatable) {
        for (int i = 0; i < t.size(); i++) {
            if (!targets.contains(t.get(i).norm) || (negatable && negatedAt(t, i))) {
                continue;
            }
            for (int j = Math.max(0, i - maxDistance); j <= Math.min(t.size() - 1, i + maxDistance); j++) {
                if (j != i && anchors.contains(t.get(j).norm)) {
                    return true;
                }
            }
        }
        return false;
    }

    private static boolean hasPhrase(List<Token> t, List<List<String>> phrases, boolean negatable) {
        for (List<String> phrase : phrases) {
            for (int i = 0; i + phrase.size() <= t.size(); i++) {
                if (matchesAt(t, i, phrase) && !(negatable && negatedAt(t, i))) {
                    return true;
                }
            }
        }
        return false;
    }

    // ---------------------------------------------------------------- nap duration

    /** "45 minutes", "an hour", "1.5 hours", "1 hour 30 minutes", "two hours", "45min", "half an hour". Clamped to 0..600; null if none. */
    static Integer napMinutes(List<Token> t) {
        double total = 0;
        boolean found = false;
        int i = 0;
        while (i < t.size()) {
            String word = t.get(i).norm;

            if (word.equals("half") && i + 1 < t.size()) { // "half an hour", "half hour"
                int j = i + 1;
                if (t.get(j).norm.equals("an") || t.get(j).norm.equals("a")) {
                    j++;
                }
                if (j < t.size() && HOUR_UNITS.contains(t.get(j).norm)) {
                    total += 30;
                    found = true;
                    i = j + 1;
                    continue;
                }
            }

            // number and unit stuck together: "45min", "2h"
            int split = digitPrefixLength(word);
            if (split > 0 && split < word.length()) {
                Double value = number(word.substring(0, split));
                String unit = word.substring(split);
                if (value != null && (MINUTE_UNITS.contains(unit) || HOUR_UNITS.contains(unit))) {
                    total += value * (HOUR_UNITS.contains(unit) ? 60 : 1);
                    found = true;
                    i++;
                    continue;
                }
            }

            Double value = number(word);
            double bonusMinutes = 0;
            int unitAt = i + 1;
            if (value != null) {
                if (isAndAHalf(t, i + 1)) { // "two and a half hours"
                    value += 0.5;
                    unitAt = i + 4;
                }
            } else if ((word.equals("an") || word.equals("a")) && i + 1 < t.size() && HOUR_UNITS.contains(t.get(i + 1).norm)) {
                value = 1.0; // "an hour", "an hour and a half"
                if (isAndAHalf(t, i + 2)) {
                    bonusMinutes = 30;
                }
            }
            if (value != null && unitAt < t.size()) {
                String unit = t.get(unitAt).norm;
                if (MINUTE_UNITS.contains(unit) || HOUR_UNITS.contains(unit)) {
                    total += value * (HOUR_UNITS.contains(unit) ? 60 : 1) + bonusMinutes;
                    found = true;
                    i = unitAt + (bonusMinutes > 0 ? 4 : 1);
                    continue;
                }
            }
            i++;
        }
        if (!found) {
            return null;
        }
        return (int) Math.max(0, Math.min(MAX_NAP_MINUTES, Math.round(total)));
    }

    private static boolean isAndAHalf(List<Token> t, int at) {
        return at + 2 < t.size() && t.get(at).norm.equals("and") && t.get(at + 1).norm.equals("a") && t.get(at + 2).norm.equals("half");
    }

    /** How many leading characters are ASCII digits or a decimal point. */
    private static int digitPrefixLength(String s) {
        int k = 0;
        while (k < s.length() && (isAsciiDigit(s.charAt(k)) || s.charAt(k) == '.')) {
            k++;
        }
        return k;
    }

    /** ASCII digits (one optional decimal point) or the words one to six. Huge numbers are capped so they just clamp. */
    private static Double number(String word) {
        if (NUMBER_WORDS.containsKey(word)) {
            return NUMBER_WORDS.get(word);
        }
        if (word.isEmpty() || digitPrefixLength(word) != word.length() || word.chars().filter(c -> c == '.').count() > 1
                || word.startsWith(".") || word.endsWith(".")) {
            return null;
        }
        if (word.length() > 9) {
            return 1.0e9;
        }
        return Double.parseDouble(word);
    }
}
