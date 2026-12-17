import pg from "pg";
import { z } from "zod";
if (
  process.env.PILOT_LOCAL !== "1" ||
  !["db", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL).hostname)
)
  throw Error("Pilot lokal saja");
const id = z.uuid().parse(process.argv[2]);
const action = z.enum(["grant", "revoke"]).parse(process.argv[3]);
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const result = await client.query(
    action === "grant"
      ? "INSERT INTO operators SELECT user_id,now() FROM passkeys WHERE user_id=$1 ON CONFLICT DO NOTHING"
      : "DELETE FROM operators WHERE user_id=$1",
    [id],
  );
  console.log("Perubahan operator:", result.rowCount);
} finally {
  await client.end();
}
