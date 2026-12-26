"use client";

import { useStoreInView } from "@/components/store-in-view";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AssistantHistoryResponse, AssistantMessageView, AssistantTurnResponse, StepView, TurnStatus } from "@/lib/assistant-types";
import { MAX_MESSAGE_CHARS } from "@/lib/assistant-types";
import { browserStt, speak, STT_ERROR_TEXT, STT_LANGUAGES, type SttLanguage, type SttSession } from "@/lib/speech";
import { Icon, type IconName } from "@/components/icons";
import { Alert, Button, cx, Skeleton } from "@/components/ui";
import { Helper, type HelperMood } from "@/components/living/helper";
import life from "@/components/living/living.module.css";
import { hueClass, type Hue } from "@/lib/page-look";
import { AssistantCardView } from "./cards";

type Local = AssistantMessageView & { local?: "sending" | "failed"; clientMessageId?: string; error?: string };

const PREFS = "dtz_assistant_prefs_v1";
interface Prefs {
  lang: SttLanguage;
  autoSend: boolean;
  readAloud: boolean;
  voiceNoticeSeen: boolean;
}
const defaultPrefs: Prefs = { lang: "en-IN", autoSend: false, readAloud: false, voiceNoticeSeen: false };

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `m${Date.now()}${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, "");

const stepMark: Record<TurnStatus, { glyph: string; cls: string; word: string }> = {
  done: { glyph: "✓", cls: "text-success-700", word: "done" },
  needs_confirmation: { glyph: "?", cls: "text-warning-700", word: "waiting for you" },
  failed: { glyph: "!", cls: "text-danger-700", word: "did not work" },
  not_permitted: { glyph: "!", cls: "text-danger-700", word: "not permitted" },
  not_available: { glyph: "–", cls: "text-graphite-600", word: "not available" },
  clarify: { glyph: "?", cls: "text-info-700", word: "needs a detail" },
  info: { glyph: "•", cls: "text-graphite-600", word: "" },
  cancelled: { glyph: "–", cls: "text-graphite-600", word: "cancelled" },
};

async function call<T>(init?: RequestInit, query = ""): Promise<T> {
  const res = await fetch(`/api/app/assistant${query}`, { ...init, headers: init?.body ? { "content-type": "application/json" } : undefined, cache: "no-store" });
  const data = (await res.json().catch(() => null)) as (T & { message?: string }) | null;
  if (!res.ok || !data) throw new Error(data?.message ?? "The assistant could not be reached. Check your connection and try again.");
  return data;
}

function Steps({ steps }: { steps: StepView[] }) {
  return (
    <ul className="mb-1.5 flex flex-col gap-0.5 text-xs text-graphite-600" aria-label="Steps">
      {steps.map((s, i) => (
        <li key={i} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={cx("inline-block w-3 text-center font-semibold", stepMark[s.status].cls)}>
            {stepMark[s.status].glyph}
          </span>
          {s.label}
          {stepMark[s.status].word && <span className="sr-only">: {stepMark[s.status].word}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Decoration for a suggestion: icon and colour by the words in it. */
function lookOf(text: string): { hue: Hue; icon: IconName } {
  const t = text.toLowerCase();
  if (/stock|product|price/.test(t)) return { hue: "marigold", icon: "products" };
  if (/order|sale|today/.test(t)) return { hue: "coral", icon: "orders" };
  if (/brand|storefront|design|page/.test(t)) return { hue: "violet", icon: "storefront" };
  if (/store|shop|publish|setup|set up/.test(t)) return { hue: "pink", icon: "stores" };
  return { hue: "sky", icon: "messages" };
}

function fmtTime(s: number) {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function AssistantChat({ variant = "page", autoFocus = false, initialPrompt }: { variant?: "page" | "panel"; autoFocus?: boolean; initialPrompt?: string }) {
  const router = useRouter();
  const [messages, setMessages] = useState<Local[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [baseChips, setBaseChips] = useState<string[]>([]);
  const [engine, setEngine] = useState<AssistantHistoryResponse["engine"] | null>(null);
  const [load, setLoad] = useState<"loading" | "ready" | "error">("loading");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [prefs, setPrefs] = useState<Prefs>(defaultPrefs);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [fromVoice, setFromVoice] = useState(false);
  const [sttSupported, setSttSupported] = useState(true);
  const stt = useRef<SttSession | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const prefsRef = useRef(prefs);
  const convRef = useRef<string | null>(null);
  // Every message says which store is on screen: another tab or the Back button may have left a different one active.
  const store = useStoreInView();
  const storeRef = useRef(store?.id);
  useEffect(() => {
    storeRef.current = store?.id;
  }, [store?.id]);
  const sentInitial = useRef(false);

  const savePrefs = useCallback((next: Partial<Prefs>) => {
    setPrefs((p) => {
      const merged = { ...p, ...next };
      prefsRef.current = merged;
      try {
        localStorage.setItem(PREFS, JSON.stringify(merged));
      } catch {
        /* private mode: preferences just do not persist */
      }
      return merged;
    });
  }, []);

  const refresh = useCallback(async () => {
    setLoad("loading");
    try {
      const h = await call<AssistantHistoryResponse>(undefined, storeRef.current ? `?storeId=${storeRef.current}` : "");
      setMessages(h.messages);
      setConversationId(h.conversationId);
      convRef.current = h.conversationId;
      setBaseChips(h.suggestions);
      setEngine(h.engine);
      setLoad("ready");
    } catch {
      setLoad("error");
    }
  }, []);

  useEffect(() => {
    // Browser-only state (saved preferences, speech support) is read after mount so server and client HTML match.
    const init = async () => {
      await Promise.resolve();
      try {
        const saved = JSON.parse(localStorage.getItem(PREFS) ?? "null") as Partial<Prefs> | null;
        if (saved) {
          const merged = { ...defaultPrefs, ...saved };
          prefsRef.current = merged;
          setPrefs(merged);
        }
      } catch {
        /* ignore damaged preferences */
      }
      setSttSupported(browserStt().available());
      await refresh();
    };
    void init();
    return () => stt.current?.abort();
  }, [refresh]);

  useEffect(() => {
    if (messages.length === 0) return; // keep the welcome in view
    endRef.current?.scrollIntoView({ block: "end", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [messages, busy, load]);

  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  const applyTurn = useCallback(
    (res: AssistantTurnResponse, replaceLocalId?: string) => {
      setConversationId(res.conversationId);
      convRef.current = res.conversationId;
      setMessages((prev) => {
        const kept = prev.filter((m) => m.id !== replaceLocalId && !res.messages.some((n) => n.id === m.id));
        return [...kept, ...res.messages];
      });
      if (res.createdStoreId) {
        // The next step ("add your first product") belongs to the new store, so the screen moves there too.
        storeRef.current = res.createdStoreId;
        if (variant === "panel") router.push(`/app/stores/${res.createdStoreId}`);
      }
      const last = res.messages.at(-1);
      if (last?.role === "assistant") {
        if (prefsRef.current.readAloud) speak(last.text, prefsRef.current.lang);
        // Something really changed: let the screen behind the chat pick it up.
        if (last.status === "done" && last.steps?.length) router.refresh();
      }
    },
    [router, variant],
  );

  const send = useCallback(
    async (text: string, retry?: Local) => {
      const clean = text.trim();
      if (!clean || busy) return;
      const clientMessageId = retry?.clientMessageId ?? newId();
      const localId = retry?.id ?? `local-${clientMessageId}`;
      setBusy(true);
      setVoiceError(null);
      setMessages((prev) => [...prev.filter((m) => m.id !== localId), { id: localId, role: "user", text: clean, createdAt: new Date().toISOString(), local: "sending", clientMessageId }]);
      if (!retry) {
        setDraft("");
        setFromVoice(false);
      }
      try {
        applyTurn(await call<AssistantTurnResponse>({ method: "POST", body: JSON.stringify({ conversationId: convRef.current, text: clean, clientMessageId, storeId: storeRef.current }) }), localId);
      } catch (e) {
        const error = e instanceof Error ? e.message : "The message was not sent.";
        setMessages((prev) => prev.map((m) => (m.id === localId ? { ...m, local: "failed", error } : m)));
      } finally {
        setBusy(false);
        inputRef.current?.focus();
      }
    },
    [applyTurn, busy],
  );

  useEffect(() => {
    if (load === "ready" && initialPrompt && !sentInitial.current) {
      sentInitial.current = true;
      // Sent once per click: without this a reload or Back would send it again.
      window.history.replaceState(window.history.state, "", window.location.pathname);
      void send(initialPrompt);
    }
  }, [load, initialPrompt, send]);

  const decide = async (m: Local, decision: "confirm" | "cancel") => {
    if (!m.pending || confirming || busy) return;
    setConfirming(m.pending.id);
    try {
      const res = await call<AssistantTurnResponse>({ method: "POST", body: JSON.stringify({ conversationId: convRef.current, storeId: storeRef.current, confirm: { pendingId: m.pending.id, decision } }) });
      const outcome = res.messages.at(-1)?.status;
      const state = decision === "cancel" ? "cancelled" : outcome === "done" ? "executed" : "failed";
      setMessages((prev) => prev.map((x) => (x.id === m.id && x.pending ? { ...x, pending: { ...x.pending, state } } : x)));
      applyTurn(res);
    } catch (e) {
      setVoiceError(e instanceof Error ? e.message : "That did not go through. Nothing was changed.");
    } finally {
      setConfirming(null);
    }
  };

  const startVoice = () => {
    setVoiceError(null);
    if (!prefs.voiceNoticeSeen) savePrefs({ voiceNoticeSeen: true });
    const base = draft.trim();
    setSeconds(0);
    setRecording(true);
    stt.current = browserStt().start({
      lang: prefs.lang,
      onText: (t) => setDraft(base ? `${base} ${t}` : t),
      onError: (err) => setVoiceError(STT_ERROR_TEXT[err]),
      onEnd: (finalText) => {
        setRecording(false);
        stt.current = null;
        const text = (base ? `${base} ${finalText}` : finalText).trim();
        if (!text) return;
        setDraft(text.slice(0, MAX_MESSAGE_CHARS));
        setFromVoice(true);
        if (prefsRef.current.autoSend) void send(text.slice(0, MAX_MESSAGE_CHARS));
        else inputRef.current?.focus();
      },
    });
  };

  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const chips = (lastAssistant?.suggestions?.length ? lastAssistant.suggestions : baseChips).slice(0, 5);
  const page = variant === "page";
  const empty = load === "ready" && messages.length === 0;
  // The face follows the real state of the last turn; it never claims a result by itself.
  const mood: HelperMood = recording ? "listening" : busy || confirming ? "thinking" : lastAssistant?.status === "done" ? "happy" : lastAssistant?.status === "failed" ? "sorry" : "idle";

  return (
    <div className={cx("flex min-h-0 flex-col bg-white", page && "overflow-hidden shadow-e1", page ? "h-[calc(100dvh-17rem)] md:h-[calc(100dvh-17.5rem)] min-h-[22rem] rounded-[var(--radius-card)] border border-graphite-200" : "h-full")} data-testid="assistant-chat">
      {store && (
        <p className="shrink-0 truncate border-b border-graphite-200 px-4 py-2 text-xs text-graphite-700" data-testid="assistant-store">
          Working on <strong className="font-semibold text-navy-900">{store.name}</strong>
        </p>
      )}
      <div role="log" aria-live="polite" aria-relevant="additions" aria-label="Conversation with the assistant" className={cx(life.wallpaper, "min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-5")} tabIndex={0}>
        {load === "loading" && (
          <div className="flex flex-col gap-3" aria-label="Loading the conversation">
            <Skeleton className="h-10 w-2/3" />
            <Skeleton className="ml-auto h-10 w-1/2" />
            <Skeleton className="h-16 w-3/4" />
          </div>
        )}
        {load === "error" && (
          <Alert tone="danger">
            The conversation could not be loaded.{" "}
            <button type="button" className="min-h-11 font-medium underline" onClick={() => void refresh()}>
              Try again
            </button>
          </Alert>
        )}
        {load === "ready" && messages.length === 0 && (
          <div className="mx-auto flex max-w-xl flex-col items-center py-2 text-center" data-testid="assistant-empty">
            <Helper mood={mood} className="-my-1 w-20 sm:my-0 sm:w-32" />
            <h2 className="mt-2 text-2xl font-bold tracking-[-0.035em] text-navy-900">Tell me what you need</h2>
            <p className="mt-1.5 max-w-md text-sm leading-6 text-graphite-700">
              Type it or send a voice note, in English, Tamil or Tanglish. I can check orders and stock, add products, change prices, update your brand and storefront, and set up or publish your store.
            </p>
            {chips.length > 0 && (
              <div className={cx("stagger mt-4 grid w-full gap-2 text-left", page ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2")} aria-label="Suggestions" role="group">
                {chips.map((c) => {
                  const look = lookOf(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      disabled={busy}
                      onClick={() => void send(c)}
                      className={cx(hueClass[look.hue], page ? "max-sm:last:odd:col-span-2" : "last:odd:col-span-2", "group flex min-h-20 flex-col justify-between gap-1.5 rounded-2xl sm:min-h-24 bg-hue-soft p-3 text-left text-sm font-semibold leading-5 text-navy-900 shadow-e1 transition-transform duration-300 ease-spring hover:-translate-y-1 active:scale-90 disabled:opacity-50")}
                      data-testid="assistant-chip"
                    >
                      <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-xl bg-white text-hue-ink transition-transform duration-300 ease-spring group-hover:-rotate-6 group-hover:scale-110">
                        <Icon name={look.icon} />
                      </span>
                      <span className="break-words">{c}</span>
                    </button>
                  );
                })}
              </div>
            )}
            <p className="mt-4 text-xs leading-5 text-graphite-700">I ask before anything that is hard to undo, and I only say “done” when it really is. Every screen in the menu still works as before.</p>
          </div>
        )}
        <ol className="flex flex-col gap-3">
          {messages.map((m) =>
            m.role === "user" ? (
              <li key={m.id} className="flex flex-col items-end">
                <div className={cx(life.sayRight, "max-w-[85%] whitespace-pre-wrap break-words rounded-[1.25rem] rounded-br-md bg-navy-900 px-4 py-2.5 text-[15px] leading-6 text-white shadow-e1", m.local === "failed" && "opacity-70")} data-testid="msg-user">
                  {m.text}
                </div>
                {m.local === "failed" && (
                  <div className="mt-1 flex items-center gap-2 text-xs text-danger-700" role="alert">
                    <span>{m.error ?? "Not sent."}</span>
                    {/sign in/i.test(m.error ?? "") && (
                      <a href="/login?next=/app/assistant" className="inline-flex min-h-11 items-center font-medium underline">
                        Sign in
                      </a>
                    )}
                    <button type="button" className="inline-flex min-h-11 items-center gap-1 font-medium underline" onClick={() => void send(m.text, m)}>
                      <Icon name="retry" size="sm" /> Retry
                    </button>
                  </div>
                )}
              </li>
            ) : (
              <li key={m.id} className="flex items-end gap-2" data-testid="msg-assistant" data-status={m.status}>
                <span className="flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full bg-accent-100">
                  <Helper mood={m.id === lastAssistant?.id ? mood : "idle"} className="w-8 translate-y-0.5" />
                </span>
                <div className={cx(life.sayLeft, "min-w-0 max-w-[calc(100%-3.25rem)] rounded-[1.25rem] rounded-bl-md bg-white px-4 py-3 text-[15px] leading-6 shadow-e1 sm:max-w-[80%]")}>
                  {m.steps && m.steps.length > 0 && <Steps steps={m.steps} />}
                  <p className="whitespace-pre-wrap break-words text-graphite-900">{m.text}</p>
                  {m.cards?.map((c, i) => <AssistantCardView key={i} card={c} />)}
                  {m.pending && (
                    <div className={cx("mt-2 rounded-2xl border p-4", m.pending.card.danger ? "border-danger-700/30 bg-danger-50" : "border-warning-700/30 bg-warning-50")} data-testid="confirm-card" data-state={m.pending.state}>
                      <div className="text-sm font-semibold text-navy-900">{m.pending.card.title}</div>
                      <div className="mt-0.5 text-xs text-graphite-700">{m.pending.card.target}</div>
                      <ul className="mt-1.5 list-disc pl-5 text-sm text-graphite-900">
                        {m.pending.card.lines.map((l, i) => (
                          <li key={i}>{l}</li>
                        ))}
                      </ul>
                      {m.pending.state === "pending" ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button type="button" variant={m.pending.card.danger ? "danger" : "primary"} disabled={Boolean(confirming) || busy} onClick={() => void decide(m, "confirm")} data-testid="confirm-yes">
                            {confirming === m.pending.id ? "Working…" : m.pending.card.confirmLabel}
                          </Button>
                          <Button type="button" variant="secondary" disabled={Boolean(confirming) || busy} onClick={() => void decide(m, "cancel")} data-testid="confirm-no">
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <p className="mt-2 text-xs font-medium text-graphite-700" data-testid="confirm-state">
                          {m.pending.state === "executed" ? "Confirmed and done." : m.pending.state === "cancelled" ? "Cancelled. Nothing was changed." : m.pending.state === "expired" ? "Expired. Nothing was changed." : m.pending.state === "executing" ? "In progress…" : "Not completed. See the reply below."}
                        </p>
                      )}
                    </div>
                  )}
                  {m.notice && <p className="mt-2 rounded-md bg-info-50 px-2 py-1.5 text-xs text-info-700">{m.notice}</p>}
                </div>
              </li>
            ),
          )}
          {busy && (
            <li className="flex items-end gap-2" data-testid="assistant-working">
              <span className="flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full bg-accent-100">
                <Helper mood="thinking" className="w-8 translate-y-0.5" />
              </span>
              <div className={cx(life.sayLeft, "inline-flex items-center gap-2.5 rounded-[1.25rem] rounded-bl-md bg-white px-4 py-3 text-sm font-medium text-graphite-700 shadow-e1")}>
                <span className="flex gap-1" aria-hidden="true">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="size-2 rounded-full bg-accent-600 motion-safe:animate-bounce" style={{ animationDelay: `${i * 120}ms` }} />
                  ))}
                </span>
                Working on it…
              </div>
            </li>
          )}
        </ol>
        <div ref={endRef} />
      </div>

      <div className="border-t border-graphite-200 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-4">
        {chips.length > 0 && load === "ready" && !empty && !recording && (
          <div className="-mx-1 mb-2 flex gap-1.5 overflow-x-auto px-1 pb-1 scrollbar-none" role="group" aria-label="Suggestions">
            {chips.map((c) => (
              <button key={c} type="button" disabled={busy} onClick={() => void send(c)} className="min-h-11 shrink-0 rounded-full bg-accent-50 px-4 text-sm font-semibold text-accent-700 transition-transform duration-200 ease-spring hover:bg-accent-100 active:scale-90 disabled:opacity-50" data-testid="assistant-chip">
                {c}
              </button>
            ))}
          </div>
        )}
        {voiceError && (
          <p role="alert" className="mb-2 text-xs text-danger-700" data-testid="assistant-voice-error">
            {voiceError}
          </p>
        )}
        {recording && (
          <div className="mb-2 flex items-center gap-3 rounded-[var(--radius-card)] bg-danger-50 px-3 py-2 text-sm text-danger-700" role="status" data-testid="assistant-recording">
            <span className="flex h-5 items-end gap-0.5" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <span key={i} className="w-1 origin-bottom rounded-full bg-danger-700 motion-safe:animate-pulse" style={{ height: `${[40, 90, 60, 100, 50][i]}%`, animationDelay: `${i * 150}ms` }} />
              ))}
            </span>
            <span className="font-medium">Listening</span>
            <span className="tabular-nums">{fmtTime(seconds)}</span>
            <span className="ml-auto text-xs">Tap stop when you finish</span>
          </div>
        )}
        {fromVoice && !recording && draft && <p className="mb-1 text-xs text-graphite-600">This is what I heard. Edit it if needed, then send.</p>}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send(draft);
          }}
        >
          <label htmlFor={`assistant-input-${variant}`} className="sr-only">
            Message the assistant
          </label>
          <textarea
            id={`assistant-input-${variant}`}
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value.slice(0, MAX_MESSAGE_CHARS))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send(draft);
              }
            }}
            rows={Math.min(4, Math.max(1, draft.split("\n").length))}
            placeholder="Type a message…"
            autoFocus={autoFocus}
            enterKeyHint="send"
            className="min-h-12 min-w-0 flex-1 resize-none rounded-3xl border border-graphite-400 bg-white px-4 py-[0.6875rem] text-base text-graphite-900 placeholder:text-graphite-600 focus:border-accent-600 focus:outline-none focus:ring-2 focus:ring-accent-600/30"
            data-testid="assistant-input"
          />
          {recording ? (
            <button type="button" onClick={() => stt.current?.stop()} aria-label="Stop recording" className="inline-flex size-12 shrink-0 items-center justify-center rounded-full transition-transform duration-200 ease-spring active:scale-90 bg-danger-700 text-white" data-testid="assistant-mic-stop">
              <Icon name="stop" />
            </button>
          ) : (
            <button
              type="button"
              onClick={startVoice}
              disabled={busy || !sttSupported}
              aria-label={sttSupported ? "Record a voice note" : "Voice input is not supported in this browser"}
              title={sttSupported ? "Record a voice note" : "Voice input is not supported in this browser. You can type instead."}
              className="inline-flex size-12 shrink-0 items-center justify-center rounded-full transition-transform duration-200 ease-spring active:scale-90 border border-graphite-300 bg-white text-graphite-700 hover:border-accent-600 hover:text-accent-700 disabled:opacity-40"
              data-testid="assistant-mic"
            >
              <Icon name="mic" />
            </button>
          )}
          <button type="submit" disabled={busy || !draft.trim()} aria-label="Send message" className="inline-flex size-12 shrink-0 items-center justify-center rounded-full transition-transform duration-200 ease-spring active:scale-90 bg-accent-600 text-white hover:bg-accent-700 disabled:opacity-40" data-testid="assistant-send">
            <Icon name="messages" />
          </button>
        </form>
        <details className="mt-1 text-xs text-graphite-600">
          <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 sm:min-h-8">Voice and reply options{engine ? ` · Answered by: ${engine.label}` : ""}</summary>
          <div className="flex flex-col gap-2 pb-1 pt-1 text-sm text-graphite-700">
            <label className="flex flex-wrap items-center gap-2">
              Voice language
              <select value={prefs.lang} onChange={(e) => savePrefs({ lang: e.target.value as SttLanguage })} className="min-h-11 rounded-md border border-graphite-300 bg-white px-2 text-base" data-testid="assistant-lang">
                {STT_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="size-5" checked={prefs.autoSend} onChange={(e) => savePrefs({ autoSend: e.target.checked })} data-testid="assistant-autosend" />
              Send voice notes automatically (skip the review step)
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="size-5" checked={prefs.readAloud} onChange={(e) => savePrefs({ readAloud: e.target.checked })} />
              Read replies aloud
            </label>
            <p className="text-xs text-graphite-600">
              {sttSupported
                ? "Voice notes are turned into text by your browser. Your browser may send the audio to its own speech service to do that. DigiTechzo receives only the text and never stores audio."
                : "This browser does not support voice input, so the microphone is off. Typing works everywhere."}
            </p>
          </div>
        </details>
      </div>
    </div>
  );
}
