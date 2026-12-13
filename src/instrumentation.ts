/**
 * Runs once when the server process starts (not during `next build`).
 * Fails fast on invalid production configuration, printing which variable is wrong but never its value.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { loadConfig, ConfigError } = await import("./server/config");
  try {
    loadConfig(process.env);
  } catch (e) {
    if (e instanceof ConfigError && process.env.NODE_ENV === "production") {
      console.error(JSON.stringify({ level: "error", msg: "startup refused: invalid configuration", problems: e.problems }));
      throw e;
    }
    if (e instanceof ConfigError) {
      console.warn(JSON.stringify({ level: "warn", msg: "configuration problems (dev: continuing)", problems: e.problems }));
      return;
    }
    throw e;
  }
}
