import { redact } from "@/server/ai/redact";
import { newTraceId } from "@/server/security/crypto";

/**
 * Structured JSON logging (one line per record, stdout/stderr) with automatic redaction.
 * - String values go through the same secret/card redaction as AI prompts (`redact`).
 * - Values under sensitive KEYS (password, token, authorization, cookie, ...) are replaced wholesale.
 * - Depth, array length and string length are bounded so a log call has bounded cost.
 * Rotation is the host's job (stdout capture by systemd/docker/log driver); see docs/RUNBOOK.md.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";
const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const SENSITIVE_KEY = /pass(word|wd)?|secret|token|authorization|cookie|api[_-]?key|credential|private[_-]?key|session|signature|card|cvv|iban/i;
const MAX_DEPTH = 5;
const MAX_ARRAY = 20;
const MAX_STRING = 2000;
const MAX_KEYS = 40;

export function sanitizeLogValue(value: unknown, depth = 0, key = ""): unknown {
  if (key && SENSITIVE_KEY.test(key)) return "[REDACTED]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    const r = redact(value.length > MAX_STRING ? value.slice(0, MAX_STRING) + "…[truncated]" : value).text;
    return r;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Error) return serializeError(value, depth);
  if (depth >= MAX_DEPTH) return "[depth limit]";
  if (Array.isArray(value)) return value.slice(0, MAX_ARRAY).map((v) => sanitizeLogValue(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    let n = 0;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (n++ >= MAX_KEYS) {
        out["…"] = "[more keys omitted]";
        break;
      }
      out[k] = sanitizeLogValue(v, depth + 1, k);
    }
    return out;
  }
  return String(typeof value);
}

function serializeError(e: Error, depth: number): Record<string, unknown> {
  return {
    name: e.name,
    message: sanitizeLogValue(e.message, depth + 1),
    stack: typeof e.stack === "string" ? sanitizeLogValue(e.stack.split("\n").slice(0, 8).join("\n"), depth + 1) : undefined,
  };
}

export interface LogRecord {
  level: LogLevel;
  time: string;
  msg: string;
  [field: string]: unknown;
}

type Sink = (line: string, level: LogLevel) => void;
const defaultSink: Sink = (line, level) => {
  (level === "error" || level === "warn" ? process.stderr : process.stdout).write(line + "\n");
};

function threshold(): number {
  const raw = (process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "production" ? "info" : "debug")).toLowerCase();
  return ORDER[raw as LogLevel] ?? ORDER.info;
}

export interface Logger {
  debug(msg: string, fields?: Record<string, unknown>): void;
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
  /** Child logger carrying fixed fields (e.g. requestId). */
  child(fields: Record<string, unknown>): Logger;
}

export function createLogger(base: Record<string, unknown> = {}, sink: Sink = defaultSink): Logger {
  const emit = (level: LogLevel, msg: string, fields?: Record<string, unknown>) => {
    if (ORDER[level] < threshold()) return;
    const record = {
      level,
      time: new Date().toISOString(),
      msg: sanitizeLogValue(msg),
      ...(sanitizeLogValue({ ...base, ...fields }) as Record<string, unknown>),
    };
    try {
      sink(JSON.stringify(record), level);
    } catch {
      /* logging must never throw into request handling */
    }
  };
  return {
    debug: (m, f) => emit("debug", m, f),
    info: (m, f) => emit("info", m, f),
    warn: (m, f) => emit("warn", m, f),
    error: (m, f) => emit("error", m, f),
    child: (f) => createLogger({ ...base, ...f }, sink),
  };
}

export const logger = createLogger();

const INBOUND_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Request id: a well-formed inbound X-Request-Id is kept (for cross-system tracing); otherwise a new one. */
export function requestIdFrom(headers: Headers): string {
  const inbound = headers.get("x-request-id")?.trim();
  return inbound && INBOUND_ID.test(inbound) ? inbound : newTraceId();
}
