import { runWorkerCycle, pool } from "../../../packages/modules/commerce";
import { redisConnectionUrl } from "../../../packages/modules/config";
import { createClient } from "redis";
import { setTimeout as pause } from "node:timers/promises";

async function main() {
  const redis = createClient({
    url: redisConnectionUrl() ?? "redis://redis:6379",
    disableOfflineQueue: true,
  });
  redis.on("error", () => console.error("Redis tidak tersedia"));
  await redis.connect();
  let stopping = false;
  process.once("SIGTERM", () => {
    stopping = true;
  });
  while (!stopping) {
    try {
      await runWorkerCycle();
      await redis.set("pilot:dispatch", Date.now().toString(), { EX: 45 });
    } catch {
      console.error("Siklus worker gagal");
    }
    await pause(5000);
  }
  redis.destroy();
  await pool.end();
}

void main();
