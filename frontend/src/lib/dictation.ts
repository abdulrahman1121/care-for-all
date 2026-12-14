/*
  Dictation: speech to text with the browser's own SpeechRecognition (Chrome, Edge, Safari). Nothing is recorded or
  uploaded by CareForAll: the browser turns speech into text and we only ever see the text, which goes into the same
  note box as typed text and through the same review step before anything is saved.

  IMPORTANT (privacy): in most browsers the audio is processed by the browser maker's own cloud speech service
  (Chrome: Google, Safari: Apple), not on the device. The screen says so and asks before the first use. Pages that
  need to be sure nothing leaves the device cannot rely on this API.

  This file wraps the API so the rest of the app (and the tests) deal with a small, typed, failure-aware surface.
*/

/** The few members of the browser API we use. (TypeScript's DOM types do not include the prefixed constructor.) */
export interface RecognitionResult { readonly isFinal: boolean; readonly 0: { readonly transcript: string } }
export interface RecognitionEvent { readonly resultIndex: number; readonly results: { readonly length: number; readonly [index: number]: RecognitionResult } }
export interface RecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
export type RecognitionConstructor = new () => RecognitionLike;

export function findRecognition(scope: unknown = globalThis): RecognitionConstructor | null {
  const w = scope as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** The interpreter only understands English, so dictate in English: the browser's own English variant if it has one. */
export function dictationLanguage(browserLanguage: string | undefined): string {
  return browserLanguage && /^en(-|$)/i.test(browserLanguage) ? browserLanguage : "en-US";
}

/** Error code from the browser -> what to tell the person (and whether dictation can simply be tried again). */
export function dictationErrorMessage(code: string): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "The microphone is blocked. Allow microphone access for this site in your browser, then try again. You can still type.";
    case "audio-capture":
      return "No microphone was found. Check that one is connected, or type your note.";
    case "network":
      return "Dictation needs an internet connection and couldn't reach the speech service. Type your note, or try again when you're back online.";
    case "no-speech":
      return "We didn't hear anything. Try again, a little closer to the microphone.";
    case "language-not-supported":
      return "Dictation isn't available in this language on this device. You can still type.";
    case "aborted":
      return "";
    default:
      return "Dictation stopped unexpectedly. You can try again or type your note.";
  }
}

/** Appends a spoken phrase to the note with a single space between, never past the limit. Returns the text and whether it was cut. */
export function appendSpoken(note: string, spoken: string, limit: number): { text: string; cut: boolean } {
  const phrase = spoken.replace(/\s+/g, " ").trim();
  if (phrase === "") return { text: note, cut: false };
  const joined = note === "" || /\s$/.test(note) ? note + phrase : note + " " + phrase;
  return joined.length > limit ? { text: joined.slice(0, limit), cut: true } : { text: joined, cut: false };
}

export interface DictationHandlers {
  /** A finished phrase (add it to the note). */
  onFinal(text: string): void;
  /** The phrase being spoken right now, not final yet ("" when there is none). */
  onInterim(text: string): void;
  /** Dictation ended, for any reason. `error` is a person-readable message, or "" for a normal stop. */
  onEnd(error: string): void;
}

export interface Dictation { stop(): void }

/*
  Starts listening. Failure design:
  - the browser throws on start() if it is already running or the page is not allowed: reported through onEnd, never thrown;
  - an error event (blocked mic, no mic, network, nothing heard) ends the session with a message;
  - onEnd is called exactly once per session, whatever the order of the browser's error and end events;
  - after stop() the browser still delivers the phrase being finished; that is kept, and anything after the session has
    ended is ignored.
*/
export function startDictation(Recognition: RecognitionConstructor, handlers: DictationHandlers, language: string): Dictation {
  let recognition: RecognitionLike;
  let finished = false;
  let stopped = false;
  let error = "";

  const finish = () => {
    if (finished) return;
    finished = true;
    handlers.onInterim("");
    handlers.onEnd(error);
  };

  try {
    recognition = new Recognition();
  } catch {
    handlers.onEnd(dictationErrorMessage("unknown"));
    return { stop() {} };
  }
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = language;
  recognition.onresult = (event) => {
    if (finished) return; // a phrase finished just as the person pressed Stop is still kept: the browser delivers it before it ends
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      if (!result) continue;
      const text = result[0]?.transcript ?? "";
      if (result.isFinal) handlers.onFinal(text);
      else interim += text;
    }
    handlers.onInterim(interim);
  };
  recognition.onerror = (event) => {
    if (!stopped) error = dictationErrorMessage(event.error);
  };
  recognition.onend = finish;
  try {
    recognition.start();
  } catch {
    error = dictationErrorMessage("unknown");
    finish();
  }
  return {
    stop() {
      stopped = true;
      try { recognition.stop(); } catch { /* already stopped */ }
      // Some browsers never send "end" after stop(); do not leave the screen stuck on "Listening".
      setTimeout(finish, 1500);
    },
  };
}
