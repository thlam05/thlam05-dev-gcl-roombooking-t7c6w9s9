import { createApp } from "./app";
import { bootstrap } from "./bootstrap";
import { logger } from "./logger";
import { seed } from "./seed";

async function main() {
  await bootstrap();
  await seed();
  const port = Number(process.env.PORT ?? 5000);
  createApp().listen(port, () => {
    logger.info(`API listening on http://localhost:${port}`);
  });
}

main().catch((err) => {
  logger.error({ err }, "startup failed");
  process.exit(1);
});
