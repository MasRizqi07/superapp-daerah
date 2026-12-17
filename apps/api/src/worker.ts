import { dispatch, pool } from "../../../packages/modules/commerce";
import { createClient } from "redis";
import { setTimeout as pause } from "node:timers/promises";

async function main() {
  const redis = createClient({
    url: "redis://redis:6379",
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
      await dispatch();
      await pool.query("DELETE FROM challenges WHERE expires_at<=now()");
      await pool.query(
        "DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions WHERE expires_at<=now() LIMIT 100)",
      );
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
