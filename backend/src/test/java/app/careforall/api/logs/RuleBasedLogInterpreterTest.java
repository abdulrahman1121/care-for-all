package app.careforall.api.logs;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;
import static org.junit.jupiter.api.Assertions.assertTrue;

import app.careforall.api.data.PersonRef;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

/** Pure unit tests: no Spring, no database. */
class RuleBasedLogInterpreterTest {

    static final PersonRef EMMA_H = new PersonRef("e1", "Emma", "Hopper");
    static final PersonRef EMMA_K = new PersonRef("e2", "Emma", "Kim");
    static final PersonRef LIAM = new PersonRef("l1", "Liam", "Chen");
    static final PersonRef NOAH = new PersonRef("n1", "Noah", "Park");
    static final PersonRef ZOE = new PersonRef("z1", "Zoë", "Martin");
    static final PersonRef AB = new PersonRef("ab1", "A.B", "Smith");
    static final PersonRef JOE = new PersonRef("j1", "Jo(e", "Lee");
    static final PersonRef MARY = new PersonRef("m1", "Mary", "Jones");
    static final PersonRef MARY_ANN = new PersonRef("m2", "Mary Ann", "Lee");

    final RuleBasedLogInterpreter interpreter = new RuleBasedLogInterpreter();
    final List<PersonRef> roster = List.of(EMMA_H, EMMA_K, LIAM, NOAH, ZOE, AB, JOE, MARY, MARY_ANN);

    Interpretation run(String text) {
        return interpreter.interpret(text, roster);
    }

    List<ProposedEntry> entries(String text) {
        return run(text).entries();
    }

    ProposedEntry only(String text) {
        List<ProposedEntry> all = entries(text);
        assertEquals(1, all.size(), "expected exactly one entry for: " + text + " but got " + all);
        return all.get(0);
    }

    ProposedEntry only(String text, String category) {
        List<ProposedEntry> matching = entries(text).stream().filter(e -> e.category().equals(category)).toList();
        assertEquals(1, matching.size(), "expected exactly one " + category + " entry for: " + text);
        return matching.get(0);
    }

    // ------------------------------------------------------------------ names

    @Test
    void matchesAFirstNameAsAWholeWord() {
        ProposedEntry e = only("Liam napped");
        assertEquals("l1", e.personId());
        assertEquals("Liam C.", e.personName());
        assertTrue(e.candidates().isEmpty());
    }

    @Test
    void nameMatchingIgnoresCase() {
        assertEquals("l1", only("LIAM napped").personId());
        assertEquals("l1", only("liam napped").personId());
    }

    @Test
    void nameMatchingIgnoresAccentsBothWays() {
        assertEquals("z1", only("zoe napped").personId());
        assertEquals("z1", only("Zoë napped").personId());
        assertEquals("z1", only("Zoé napped").personId()); // accent typed as a separate combining mark
        assertEquals("l1", interpreter.interpret("Líam napped", List.of(new PersonRef("l1", "Liam", "Chen"))).entries().get(0).personId());
    }

    @Test
    void aNameInsideAnotherWordIsNotAMatch() {
        ProposedEntry e = only("Liamson napped");
        assertNull(e.personId());
        ProposedEntry f = only("Emmanuel napped");
        assertNull(f.personId());
        assertTrue(f.candidates().isEmpty());
    }

    @Test
    void twoChildrenWithTheSameFirstNameAreAmbiguousWithoutMoreInformation() {
        ProposedEntry e = only("Emma ate lunch");
        assertNull(e.personId());
        assertNull(e.personName());
        assertEquals(List.of(new Candidate("e1", "Emma H."), new Candidate("e2", "Emma K.")), e.candidates().stream()
                .sorted(java.util.Comparator.comparing(Candidate::personId)).toList());
        assertTrue(run("Emma ate lunch").warnings().stream().anyMatch(w -> w.contains("more than one child")));
    }

    @Test
    void aLastInitialPicksOneOfTwoChildrenWithTheSameFirstName() {
        assertEquals("e1", only("Emma H ate lunch").personId());
        assertEquals("e2", only("Emma K ate lunch").personId());
    }

    @Test
    void aLastNamePicksOneOfTwoChildrenWithTheSameFirstName() {
        assertEquals("e1", only("Emma Hopper ate lunch").personId());
        assertEquals("e2", only("emma kim ate lunch").personId());
    }

    @Test
    void aNonMatchingLastNameLeavesItAmbiguous() {
        ProposedEntry e = only("Emma Zed ate lunch");
        assertNull(e.personId());
        assertEquals(2, e.candidates().size());
    }

    @Test
    void aLowercaseLetterAfterTheNameIsNotAnInitial() {
        ProposedEntry e = only("Emma h ate lunch");
        assertNull(e.personId());
        assertEquals(2, e.candidates().size());
        // and with a single Emma, "Emma a bit sad" must not be read as "Emma A."
        ProposedEntry single = interpreter.interpret("Emma a bit sad", List.of(EMMA_H)).entries().get(0);
        assertEquals("e1", single.personId());
    }

    @Test
    void aSingleChildWithThatFirstNameIsMatchedEvenIfTheTextAddsADifferentLastName() {
        assertEquals("l1", only("Liam Zed napped").personId()); // first name matched exactly; the extra word is just a word
    }

    @Test
    void aNameThatMatchesNobodyIsNeverGuessed() {
        Interpretation r = run("Mia ate all her lunch");
        ProposedEntry e = r.entries().get(0);
        assertNull(e.personId());
        assertTrue(e.candidates().isEmpty());
        assertTrue(r.warnings().stream().anyMatch(w -> w.contains("Mia") && w.contains("roster")), r.warnings().toString());
    }

    @Test
    void anUnknownNameDoesNotInheritThePreviousChildAndNeitherDoesTheNextPronoun() {
        List<ProposedEntry> e = entries("Liam napped. Mia napped. She woke up.");
        assertEquals("l1", e.get(0).personId());
        assertNull(e.get(1).personId());
        assertNull(e.get(2).personId());
    }

    @Test
    void commonOpenersAreNotReportedAsUnknownChildren() {
        for (String text : List.of("Today she napped", "Great nap", "Then ate lunch", "After lunch napped", "Lunch was good")) {
            Interpretation r = run(text);
            assertTrue(r.warnings().stream().noneMatch(w -> w.contains("does not match anyone")), text + " -> " + r.warnings());
        }
    }

    @Test
    void theLongerFirstNameWinsWhenOneNameStartsWithAnother() {
        assertEquals("m2", only("Mary Ann napped").personId());
        assertEquals("m1", only("Mary napped").personId());
    }

    @Test
    void anEmptyRosterGivesWarningsAndNoMatches() {
        Interpretation r = interpreter.interpret("Liam napped", List.of());
        assertNull(r.entries().get(0).personId());
        assertTrue(r.warnings().stream().anyMatch(w -> w.contains("no children")));
    }

    @Test
    void namesWithRegularExpressionCharactersAreMatchedLiterally() {
        assertEquals("ab1", only("A.B ate lunch").personId()); // the dot inside the name is not a sentence end
        assertEquals("j1", only("Jo(e napped").personId());
        assertNull(only("AxB ate lunch").personId()); // "." is not a wildcard
        assertNull(only("Joe napped").personId());
    }

    // ------------------------------------------------------------------ clauses and inheritance

    @Test
    void aClauseWithNoNameInheritsThePreviousChild() {
        List<ProposedEntry> e = entries("Liam ate lunch. He napped for 30 minutes. Her mood was happy.");
        assertEquals(3, e.size());
        assertTrue(e.stream().allMatch(x -> "l1".equals(x.personId())));
    }

    @Test
    void theFirstClauseWithNoNameAndNoPreviousChildHasNoPerson() {
        Interpretation r = run("She ate lunch");
        assertNull(r.entries().get(0).personId());
        assertTrue(r.warnings().stream().anyMatch(w -> w.contains("not linked")));
    }

    @Test
    void aNewNameSwitchesTheChild() {
        List<ProposedEntry> e = entries("Liam ate lunch. Noah napped. He slept well.");
        assertEquals(List.of("l1", "n1", "n1"), e.stream().map(ProposedEntry::personId).toList());
    }

    @Test
    void clausesEndAtAllTheSeparators() {
        assertEquals(5, entries("Liam ate lunch! Liam napped? Liam cried; Liam played\nLiam fell").size());
    }

    @Test
    void aFullStopInsideANumberOrNameDoesNotEndTheClause() {
        ProposedEntry nap = only("Liam napped for 1.5 hours");
        assertEquals(90, nap.minutes());
    }

    @Test
    void aNameWithItsInitialOnItsOwnSaysWhoNotWhat() {
        List<ProposedEntry> e = entries("Liam C. ate lunch");
        assertEquals(1, e.size());
        assertEquals("l1", e.get(0).personId());
        assertEquals("meal", e.get(0).category());
    }

    @Test
    void twoChildrenInOneClauseGetOneEntryEach() {
        List<ProposedEntry> e = entries("Liam and Noah napped");
        assertEquals(List.of("l1", "n1"), e.stream().map(ProposedEntry::personId).toList());
    }

    @Test
    void oneEntryPerCategoryInOneClause() {
        List<ProposedEntry> e = entries("Liam ate all his lunch and napped for 45 minutes");
        assertEquals(List.of("meal", "nap"), e.stream().map(ProposedEntry::category).toList());
        assertEquals("positive", e.get(0).tone());
        assertNull(e.get(0).minutes());
        assertEquals(45, e.get(1).minutes());
    }

    @Test
    void noRecognisedCategoryIsANeutralNote() {
        ProposedEntry e = only("Liam was lovely today");
        assertEquals("note", e.category());
        assertEquals("neutral", e.tone());
        assertNull(e.minutes());
    }

    @Test
    void sourceTextAndDetailAreTheClause() {
        ProposedEntry e = only("  Liam ate lunch.  ");
        assertEquals("Liam ate lunch", e.sourceText());
        assertEquals("Liam ate lunch", e.detail());
    }

    @Test
    void detailIsAtMost300CharactersAndNeverSplitsAnEmoji() {
        String longClause = "Liam ate " + "😀".repeat(400);
        ProposedEntry e = only(longClause);
        assertEquals(300, e.detail().codePointCount(0, e.detail().length()));
        assertFalse(Character.isHighSurrogate(e.detail().charAt(e.detail().length() - 1)), "must not end in half of an emoji");
        assertEquals(longClause.strip(), e.sourceText());
    }

    // ------------------------------------------------------------------ tone

    @ParameterizedTest
    @ValueSource(strings = {"Liam ate little", "Liam barely ate his lunch", "Liam refused lunch", "Liam didn't eat", "Liam did not eat his snack",
            "Liam wouldn't eat", "Liam was not hungry at lunch", "Liam refused food", "Liam hardly touched his lunch, ate nothing"})
    void mealConcern(String text) {
        assertEquals("concern", only(text, "meal").tone(), text);
    }

    @ParameterizedTest
    @ValueSource(strings = {"Liam ate all his lunch", "Liam ate everything", "Liam ate well", "Liam finished his snack", "Liam ate his whole lunch"})
    void mealPositive(String text) {
        assertEquals("positive", only(text, "meal").tone(), text);
    }

    @Test
    void anOrdinaryMealIsNeutral() {
        assertEquals("neutral", only("Liam had a snack", "meal").tone());
    }

    @ParameterizedTest
    @ValueSource(strings = {"Liam cried", "Liam was upset", "Liam was fussy", "Liam had a tantrum", "Liam was crying at drop off", "Liam was not happy"})
    void moodConcern(String text) {
        assertEquals("concern", only(text, "mood").tone(), text);
    }

    @ParameterizedTest
    @ValueSource(strings = {"Liam was happy", "Liam smiled a lot", "Liam was calm", "Liam giggled"})
    void moodPositive(String text) {
        assertEquals("positive", only(text, "mood").tone(), text);
    }

    @ParameterizedTest
    @ValueSource(strings = {"Liam had a fever", "Liam has a cough", "Liam threw up", "Liam has a runny nose", "Liam has a rash", "Liam is sick"})
    void healthConcern(String text) {
        assertEquals("concern", only(text, "health").tone(), text);
    }

    @Test
    void aNormalTemperatureReadingIsNotAConcern() {
        ProposedEntry e = only("Liam temperature taken");
        assertEquals("health", e.category());
        assertEquals("neutral", e.tone());
    }

    @ParameterizedTest
    @ValueSource(strings = {"Liam fell", "Liam bumped his head", "Liam got a scrape", "Liam has a bruise", "Liam bit another child", "Liam was hurt"})
    void incidentsAreConcerns(String text) {
        ProposedEntry e = only(text, "incident");
        assertEquals("concern", e.tone(), text);
    }

    @ParameterizedTest
    @ValueSource(strings = {"Liam didn't cry", "Liam did not cry", "Liam was not upset", "Liam wasn't fussy", "Liam never cried", "no tantrum today for Liam"})
    void negatedMoodWordsAreNotConcerns(String text) {
        assertEquals("neutral", only(text, "mood").tone(), text);
    }

    @ParameterizedTest
    @ValueSource(strings = {"Liam has no fever", "Liam has no fever or cough", "Liam did not throw up and has no runny nose", "Liam doesn't have a rash"})
    void negatedHealthWordsAreNotConcerns(String text) {
        assertEquals("neutral", only(text, "health").tone(), text);
    }

    @Test
    void negatedIncidentsAreNotConcerns() {
        assertEquals("neutral", only("Liam didn't fall", "incident").tone());
        assertEquals("neutral", only("Liam had no bumps", "incident").tone());
    }

    @Test
    void aNegationEndsAtButAndDoesNotReachMoreThanThreeWordsBack() {
        assertEquals("concern", only("Liam has no fever but a cough", "health").tone());
        assertEquals("concern", only("Liam has no fever but cough", "health").tone()); // "no" is exactly 3 words back, only "but" stops it
        assertEquals("concern", only("Liam never ever really truly cried", "mood").tone()); // "never" is 4 words back
        assertEquals("neutral", only("Liam never ever really cried", "mood").tone()); // "never" is exactly 3 words back
    }

    @Test
    void concernBeatsPositiveInTheSameCategory() {
        assertEquals("concern", only("Liam was happy but then cried", "mood").tone());
    }

    @Test
    void toneIsDecidedPerCategory() {
        List<ProposedEntry> e = entries("Liam ate all his lunch but cried afterwards");
        assertEquals("positive", only("Liam ate all his lunch but cried afterwards", "meal").tone());
        assertEquals("concern", only("Liam ate all his lunch but cried afterwards", "mood").tone());
        assertEquals(2, e.size());
        // and the other way round: a good nap does not make a refused lunch positive
        assertEquals("concern", only("Liam refused lunch and slept well", "meal").tone());
        assertEquals("positive", only("Liam refused lunch and slept well", "nap").tone());
    }

    @Test
    void napTones() {
        assertEquals("positive", only("Liam slept well", "nap").tone());
        assertEquals("concern", only("Liam didn't nap", "nap").tone());
        assertEquals("concern", only("Liam slept badly", "nap").tone());
        assertEquals("neutral", only("Liam napped", "nap").tone());
    }

    @Test
    void activityTones() {
        assertEquals("positive", only("Liam loved painting", "activity").tone());
        assertEquals("neutral", only("Liam played with blocks", "activity").tone());
    }

    // ------------------------------------------------------------------ category traps

    @Test
    void fellAsleepIsANapNotAnIncident() {
        List<ProposedEntry> e = entries("Liam fell asleep at once");
        assertEquals(List.of("nap"), e.stream().map(ProposedEntry::category).toList());
    }

    @Test
    void aBitIsNotABite() {
        assertEquals("mood", only("Liam was a bit sad").category());
        assertEquals("mood", only("Liam was sad a little bit").category());
        assertEquals("incident", only("Liam bit another child").category());
    }

    @Test
    void theRestOfSomethingIsNotARest() {
        assertEquals("meal", only("Liam ate the rest of his lunch").category());
    }

    // ------------------------------------------------------------------ nap minutes

    @ParameterizedTest
    @CsvSource(delimiter = '|', nullValues = "null", value = {
            "Liam napped for 45 minutes|45",
            "Liam napped 45 mins|45",
            "Liam napped for 45 min|45",
            "Liam napped for 45min|45",
            "Liam napped for an hour|60",
            "Liam napped for 1 hour|60",
            "Liam napped for 1.5 hours|90",
            "Liam napped for 1 hour 30 minutes|90",
            "Liam napped for 1 hour and 30 minutes|90",
            "Liam napped for two hours|120",
            "Liam napped for Two Hours|120",
            "Liam napped for half an hour|30",
            "Liam napped for an hour and a half|90",
            "Liam napped for two and a half hours|150",
            "Liam napped for 20 hours|600",
            "Liam napped for 99999999999999999999 minutes|600",
            "Liam napped for 0 minutes|0",
            "Liam napped|null",
            "Liam napped at 2 o'clock|null",
            "Liam napped for a while|null",
            "Liam napped for seven hours|null",
    })
    void napMinutes(String text, String expected) {
        Integer minutes = only(text, "nap").minutes();
        if (expected == null) {
            assertNull(minutes, text);
        } else {
            assertEquals(Integer.valueOf(expected), minutes, text);
        }
    }

    @Test
    void minutesAreOnlyForNaps() {
        ProposedEntry meal = only("Liam ate lunch for 30 minutes", "meal");
        assertNull(meal.minutes());
    }

    // ------------------------------------------------------------------ limits and hostile input

    @Test
    void atMost40EntriesAndAWarningWhenMoreWouldHaveBeenCreated() {
        Interpretation r = run("Liam ate. ".repeat(400));
        assertEquals(40, r.entries().size());
        assertTrue(r.warnings().contains(RuleBasedLogInterpreter.TOO_MANY_ENTRIES));
    }

    @Test
    void exactly40EntriesIsNotTooMany() {
        Interpretation r = run("Liam ate. ".repeat(40));
        assertEquals(40, r.entries().size());
        assertFalse(r.warnings().contains(RuleBasedLogInterpreter.TOO_MANY_ENTRIES));
    }

    @Test
    void warningsAreNotRepeated() {
        Interpretation r = run("Mia ate. Mia napped. Mia cried.");
        assertEquals(r.warnings().size(), r.warnings().stream().distinct().count());
    }

    @Test
    void theSameInputAlwaysGivesTheSameAnswer() {
        String text = "Emma ate little. She cried. Liam napped for an hour.";
        assertEquals(run(text), run(text));
    }

    static List<String> hostileInputs() {
        List<String> list = new ArrayList<>();
        list.add("");
        list.add("   \n\t ");
        list.add("...!!!???;;;");
        list.add("a".repeat(2000));
        list.add("ate. ".repeat(400));
        list.add("Liam ".repeat(400));
        list.add("😀".repeat(1000));
        list.add("😀 Liam 😊 napped 😴");
        list.add("مرحبا Liam نام ساعتين ؟");
        list.add("ליאם ate lunch");
        list.add("Liam\u0000 napped\u0000\u0000");
        list.add("\u0000".repeat(500));
        list.add("Liam \uD800 napped \uDC00 and \uD83D"); // unpaired halves of emoji
        list.add("((((((((((((((((((((((((((((((((((((((((a)*)*)*)*)*)*)*)*");
        list.add(".*+?[](){}|\\^$ Liam napped");
        list.add("1".repeat(2000) + " minutes napped");
        list.add("napped for " + "9".repeat(1900) + " minutes");
        list.add("Liam " + "́".repeat(1000) + " napped");
        list.add("İİİ ate");
        return list;
    }

    @Test
    void hostileInputNeverThrowsAndNeverHangs() {
        for (String text : hostileInputs()) {
            Interpretation r = assertTimeoutPreemptively(Duration.ofSeconds(2), () -> run(text), "input starting: " + text.substring(0, Math.min(20, text.length())));
            assertNotNull(r.entries());
            assertTrue(r.entries().size() <= 40);
            for (ProposedEntry e : r.entries()) {
                assertTrue(e.detail().codePointCount(0, e.detail().length()) <= 300);
                assertFalse(e.sourceText().contains("\u0000"), "NUL must never travel on");
                assertTrue(e.minutes() == null || (e.minutes() >= 0 && e.minutes() <= 600));
                assertNoLoneSurrogate(e.sourceText());
                assertNoLoneSurrogate(e.detail());
            }
        }
    }

    static void assertNoLoneSurrogate(String s) {
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (Character.isHighSurrogate(c)) {
                assertTrue(i + 1 < s.length() && Character.isLowSurrogate(s.charAt(i + 1)), "lone high surrogate");
                i++;
            } else {
                assertFalse(Character.isLowSurrogate(c), "lone low surrogate");
            }
        }
    }

    @Test
    void nullTextAndNullRosterAreHandled() {
        assertTrue(interpreter.interpret(null, roster).entries().isEmpty());
        assertEquals(1, interpreter.interpret("Liam napped", null).entries().size());
    }

    @Test
    void aBigRosterAndAHugeNoteStillFinishQuickly() {
        List<PersonRef> big = new ArrayList<>();
        for (int i = 0; i < 500; i++) {
            big.add(new PersonRef("p" + i, "Emma", "Surname" + i));
        }
        String text = "Emma ".repeat(380); // worst case for name matching: every word starts a match attempt
        Interpretation r = assertTimeoutPreemptively(Duration.ofSeconds(3), () -> interpreter.interpret(text, big));
        assertTrue(r.entries().size() <= 40);
    }

    @Test
    void childrenWithAwkwardNamesInTheRosterDoNotBreakAnything() {
        List<PersonRef> odd = List.of(new PersonRef("1", "()", "[]"), new PersonRef("2", "", ""), new PersonRef("3", "\u0000", "x"),
                new PersonRef("4", ".*", "(a+)+$"), new PersonRef("5", "Li😀m", "😀"), new PersonRef("6", "Liam", ""));
        Interpretation r = interpreter.interpret("Liam napped. .* ate. Li😀m cried", odd);
        assertEquals("6", r.entries().get(0).personId());
    }
}
