/**
 * Development-only SIGTERM guard.
 *
 * Hermes' WhatsApp reconnect loop probes `/health` every ~5 minutes and then
 * sends SIGTERM to the Next.js listener. Next's own SIGTERM handler would exit
 * the dev server, so we keep replacing SIGTERM listeners with a no-op while
 * developing. Ctrl+C (SIGINT) and `npm run dev:stop` still stop the server.
 */
const warn = () => {
  console.warn(
    "[dev] Ignoring external SIGTERM (health watchdog). Use Ctrl+C or `npm run dev:stop` to stop the dev server.",
  );
};

if (process.env.NODE_ENV !== "production") {
  process.on("SIGTERM", warn);

  const guard = setInterval(() => {
    process.removeAllListeners("SIGTERM");
    process.on("SIGTERM", warn);
  }, 500);

  guard.unref();
}
