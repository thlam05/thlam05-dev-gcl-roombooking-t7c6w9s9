import { getPool } from "@scaffold/db";
import { bootstrap } from "./bootstrap";
import { logger } from "./logger";
import { seed } from "./seed";

bootstrap()
  .then(seed)
  .then(() => logger.info("seed complete"))
  .catch((err) => {
    logger.error({ err }, "seed failed");
    process.exitCode = 1;
  })
  .finally(() => getPool().end());
