import { createApp } from "./app";
import { completeFinished } from "./bookings-service";
import { bootstrap } from "./bootstrap";
import { logger } from "./logger";
import { seed } from "./seed";

async function main() {
  await bootstrap();
  await seed();
  const sweep = () => completeFinished().catch((err) => logger.error({ err }, "booking sweep failed"));
  setInterval(sweep, 5 * 60_000).unref();
  const port = Number(process.env.PORT ?? 5000);
  createApp().listen(port, () => {
    logger.info(`API listening on http://localhost:${port}`);
  });
}

main().catch((err) => {
  logger.error({ err }, "startup failed");
  process.exit(1);
});
