/**
 * Speech-to-text behind one small interface.
 *
 *  - `browserStt`: the browser's Web Speech API (SpeechRecognition). No server cost and no audio reaches
 *    our servers; the browser itself may send audio to its own speech service, which the UI says once.
 *  - `serverStt`: placeholder for a server-side provider. NOT configured (a paid provider needs approval),
 *    so it always reports "not_configured".
 *
 * No audio is recorded, uploaded or stored by this code; only the resulting text is used.
 */
export const STT_LANGUAGES = [
  { code: "ta-IN", label: "தமிழ் (Tamil)" },
  { code: "en-IN", label: "English (India)" },
  { code: "en-US", label: "English (US)" },
] as const;
export type SttLanguage = (typeof STT_LANGUAGES)[number]["code"];

export type SttError = "unsupported" | "permission_denied" | "no_speech" | "network" | "not_configured" | "failed";

export const STT_ERROR_TEXT: Record<SttError, string> = {
  unsupported: "Voice input is not supported in this browser. You can type instead.",
  permission_denied: "The microphone is blocked for this site. Allow it in your browser settings, or type instead.",
  no_speech: "I did not hear anything. Tap the microphone and try again, or type instead.",
  network: "The browser's speech service could not be reached. Check your connection, or type instead.",
  not_configured: "Server speech-to-text is not set up. Use the browser microphone or type instead.",
  failed: "Voice input stopped unexpectedly. Try again, or type instead.",
};

export interface SttHandlers {
  lang: SttLanguage;
  /** Text heard so far (final + interim), replaced on every update. */
  onText: (text: string) => void;
  onError: (error: SttError) => void;
  /** Always called once when listening has stopped, with the final text. */
  onEnd: (finalText: string) => void;
}

export interface SttSession {
  /** Finish and deliver what was heard. */
  stop(): void;
  /** Discard. */
  abort(): void;
}

export interface SpeechToText {
  readonly kind: "browser" | "server";
  available(): boolean;
  start(h: SttHandlers): SttSession;
}

/* Minimal structural types: the Web Speech API is not in every TypeScript DOM lib. */
interface RecognitionAlternative {
  transcript: string;
}
interface RecognitionResult {
  isFinal: boolean;
  0: RecognitionAlternative;
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
export interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => RecognitionLike;
interface SpeechHost {
  SpeechRecognition?: RecognitionCtor;
  webkitSpeechRecognition?: RecognitionCtor;
}

const ctorOf = (host: SpeechHost | undefined): RecognitionCtor | undefined => host?.SpeechRecognition ?? host?.webkitSpeechRecognition;

export function mapSttError(code: string): SttError {
  if (code === "not-allowed" || code === "service-not-allowed") return "permission_denied";
  if (code === "no-speech") return "no_speech";
  if (code === "network") return "network";
  if (code === "audio-capture") return "permission_denied";
  return "failed";
}

/** `host` defaults to `window`; tests pass a fake. */
export function browserStt(host?: SpeechHost): SpeechToText {
  const h = () => host ?? (typeof window === "undefined" ? undefined : (window as unknown as SpeechHost));
  return {
    kind: "browser",
    available: () => Boolean(ctorOf(h())),
    start(handlers) {
      const Ctor = ctorOf(h());
      if (!Ctor) {
        handlers.onError("unsupported");
        handlers.onEnd("");
        return { stop() {}, abort() {} };
      }
      const rec = new Ctor();
      rec.lang = handlers.lang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      let finalText = "";
      let aborted = false;
      let ended = false;
      rec.onresult = (e) => {
        let interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i]!;
          if (r.isFinal) finalText = `${finalText} ${r[0].transcript}`.trim();
          else interim += r[0].transcript;
        }
        if (!aborted) handlers.onText(`${finalText} ${interim}`.trim());
      };
      rec.onerror = (e) => {
        if (e.error === "aborted") return;
        handlers.onError(mapSttError(e.error));
      };
      rec.onend = () => {
        if (ended) return;
        ended = true;
        handlers.onEnd(aborted ? "" : finalText);
      };
      try {
        rec.start();
      } catch {
        handlers.onError("failed");
        ended = true;
        handlers.onEnd("");
      }
      return {
        stop: () => rec.stop(),
        abort: () => {
          aborted = true;
          rec.abort();
        },
      };
    },
  };
}

/** Server speech-to-text is intentionally not implemented: it needs a paid provider and founder approval. */
export const serverStt: SpeechToText = {
  kind: "server",
  available: () => false,
  start(handlers) {
    handlers.onError("not_configured");
    handlers.onEnd("");
    return { stop() {}, abort() {} };
  },
};

/** Reads a reply aloud with the browser's own voice. Returns false when unsupported. */
export function speak(text: string, lang: SttLanguage): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.slice(0, 600));
  u.lang = lang;
  window.speechSynthesis.speak(u);
  return true;
}
