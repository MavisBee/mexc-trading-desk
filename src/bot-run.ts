import { BOT_DRY_RUN } from "./env";
import { logVersion, rootLog } from "./logger";
import { installShutdownHandlers } from "./signals";
import { runBotLoop } from "./bot/runner";

async function main(): Promise<void> {
  logVersion();
  if (!BOT_DRY_RUN) throw Error("Paper-only release: set BOT_DRY_RUN=true");
  installShutdownHandlers(() => rootLog.info("Shutdown requested; exiting after tick."));
  await runBotLoop();
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
