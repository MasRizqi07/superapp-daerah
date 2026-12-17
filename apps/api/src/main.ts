import "reflect-metadata";
import { privateFile } from "../../../packages/modules/media";
import {
  StreamableFile,
  Res,
  Controller,
  Get,
  Post,
  Body,
  Param,
  Headers,
  Module,
  HttpException,
  Header,
  ForbiddenException,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { z } from "zod";
import {
  actionMeta,
  actions,
  change,
  checkout,
  Conflict,
  createOrder,
  dispatch,
  pool,
} from "../../../packages/modules/commerce";
import {
  cashierSummary,
  cookieName,
  current,
  guest,
  ledgerCsv,
  manage,
  summary,
} from "../../../packages/modules/merchant";
import { options, finish } from "../../../packages/modules/identity";
import {
  operatorOverview,
  updateProfile,
} from "../../../packages/modules/review";
import {
  checkRateLimit,
  TooManyRequests,
} from "../../../packages/modules/rate-limit";
import { createClient } from "redis";

const redis =
  process.env.PILOT_COMPOSE === "1"
    ? createClient({ url: "redis://redis:6379", disableOfflineQueue: true })
    : null;

async function identity(cookie: string) {
  const actor = await current(cookie);
  if (!actor)
    throw new ForbiddenException("Sesi berakhir. Muat ulang halaman.");
  return actor;
}

async function execute<T>(mode: string, run: () => Promise<T>) {
  if (mode !== "local") throw new ForbiddenException();
  try {
    return await run();
  } catch (e) {
    if (e instanceof TooManyRequests) throw new HttpException(e.message, 429);
    if (e instanceof z.ZodError)
      throw new HttpException("Data tidak valid", 422);
    if (e instanceof Conflict) throw new HttpException(e.message, 409);
    throw e;
  }
}

@Controller("api/v1")
class Api {
  @Get("health")
  @Header("Cache-Control", "no-store")
  async health() {
    if (
      !(await pool.query("SELECT 1 FROM pilot_migrations WHERE version='006'"))
        .rowCount
    )
      throw new HttpException("Migrasi diperlukan", 503);
    if (redis && (!redis.isReady || !(await redis.get("pilot:dispatch"))))
      throw new HttpException("Worker belum siap", 503);
    return {
      status: "ok",
      migration: "006",
      worker: redis ? "separate" : "inline",
    };
  }

  @Get("photos/:version")
  @Header("X-Content-Type-Options", "nosniff")
  @Header("Cache-Control", "public, max-age=86400, immutable")
  async photo(@Param("version") version: string) {
    if (!z.uuid().safeParse(version).success)
      throw new HttpException("Tidak ditemukan", 404);
    const file = (
      await pool.query("SELECT image FROM product_photos WHERE version=$1", [
        version,
      ])
    ).rows[0];
    if (!file) throw new HttpException("Tidak ditemukan", 404);
    return new StreamableFile(file.image, { type: "image/webp" });
  }

  @Get("attachments/:id")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async attachment(@Headers("cookie") cookie: string, @Param("id") id: string) {
    const file = await privateFile(cookie, id);
    if (!file) throw new HttpException("Tidak ditemukan", 404);
    return new StreamableFile(file, { type: "image/webp" });
  }

  @Get("merchant/ledger.csv")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  @Header(
    "Content-Disposition",
    'attachment; filename="pembukuan-pasarloka.csv"',
  )
  async exportLedger(@Headers("cookie") cookie: string) {
    const actor = await identity(cookie);
    if (actor.role !== "OWNER" || !actor.store_id)
      throw new ForbiddenException("Akses pemilik toko diperlukan");
    const csv = await ledgerCsv(actor.store_id);
    return new StreamableFile(Buffer.from(csv, "utf8"), {
      type: "text/csv; charset=utf-8",
    });
  }

  @Post("account")
  async account(
    @Headers("cookie") cookie: string,
    @Headers("x-pilot") mode: string,
    @Body() body: unknown,
  ) {
    const actor = await identity(cookie);
    if (!actor.verified) throw new ForbiddenException();
    return execute(mode, () => {
      checkRateLimit("account:" + actor.user_id, 40, 60_000);
      return updateProfile(cookie, body);
    });
  }

  @Post("identity/:step/:action")
  async passkey(
    @Headers("cookie") cookie: string,
    @Headers("x-pilot") mode: string,
    @Param("step") step: string,
    @Param("action") action: string,
    @Body() body: unknown,
    @Res({ passthrough: true })
    response: { header: (key: string, value: string) => unknown },
  ) {
    const actor = await identity(cookie);
    return execute(mode, async () => {
      checkRateLimit("identity:" + actor.user_id, 30, 60_000);
      if (step === "options") return options(cookie, action, actor.user_id);
      if (step !== "finish")
        throw new HttpException("Tahap tidak dikenal", 404);
      const token = await finish(cookie, action, body);
      response.header(
        "Set-Cookie",
        cookieName +
          "=" +
          token +
          "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" +
          (token ? 604800 : 0),
      );
      return { ok: true };
    });
  }

  @Post("session")
  async session(
    @Headers("cookie") cookie: string,
    @Headers("x-pilot") mode: string,
    @Res({ passthrough: true })
    response: { header: (name: string, value: string) => unknown },
  ) {
    return execute(mode, async () => {
      let actor = await current(cookie);
      if (!actor) {
        const token = await guest();
        response.header(
          "Set-Cookie",
          cookieName +
            "=" +
            token +
            "; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800",
        );
        actor = await identity(cookieName + "=" + token);
      }
      if (actor.operator) {
        const overview = await operatorOverview();
        Object.assign(actor, overview);
      }
      if (actor.role === "OWNER") {
        return { ...actor, ...(await summary(actor.store_id)) };
      }
      if (actor.role === "CASHIER") {
        return { ...actor, ...(await cashierSummary(actor.store_id)) };
      }
      return actor;
    });
  }

  @Post("merchant")
  async merchant(
    @Headers("cookie") cookie: string,
    @Headers("x-pilot") mode: string,
    @Headers("idempotency-key") key: string,
    @Body() body: unknown,
  ) {
    const actor = await identity(cookie);
    return execute(mode, () => {
      checkRateLimit("merchant:" + actor.user_id, 80, 60_000);
      return manage(actor.user_id, z.uuid().parse(key), body);
    });
  }

  @Get("catalog")
  @Header("Cache-Control", "no-store")
  async catalog() {
    return (
      await pool.query(
        `SELECT p.*,
          (SELECT version FROM product_photos WHERE product_id=p.id) photo,
          s.license_deadline,s.name store,s.district,
          i.on_hand-i.reserved-i.allocated available
         FROM products p
         JOIN stores s ON p.store_id=s.id
         JOIN inventory i ON i.product_id=p.id
         WHERE p.active
         ORDER BY p.id`,
      )
    ).rows;
  }

  @Get("orders")
  @Header("Cache-Control", "no-store")
  async orders(@Headers("cookie") cookie: string) {
    const actor = await identity(cookie);
    return (
      await pool.query(
        `SELECT o.id,o.status,o.channel,o.total,o.shipping_fee,o.fulfillment,
          o.delivery_district,o.delivery_address,o.customer_note,o.payment_method,
          o.dispute_reason,o.resolution_note,
          CASE WHEN o.status IN ('PAID','DELIVERED') THEN o.pickup_code END AS pickup_code,
          o.created_at,o.expires_at,o.delivered_at,o.settled_at,
          s.name store,s.district,
          t.received AS cash_received,t.change_due,
          string_agg(i.name||' × '||i.quantity,', ' ORDER BY i.product_id) detail,
          json_agg(json_build_object('name',i.name,'qty',i.quantity,'price',i.unit_price) ORDER BY i.product_id) items
         FROM orders o
         JOIN stores s ON s.id=o.store_id
         JOIN order_items i ON o.id=i.order_id
         LEFT JOIN pos_tenders t ON t.order_id=o.id
         WHERE o.user_id=$1
         GROUP BY o.id,s.name,s.district,t.received,t.change_due
         ORDER BY o.created_at DESC
         LIMIT 50`,
        [actor.user_id],
      )
    ).rows;
  }

  @Post("checkout")
  async create(
    @Headers("cookie") cookie: string,
    @Headers("x-pilot") mode: string,
    @Headers("idempotency-key") key: string,
    @Body() body: unknown,
  ) {
    const actor = await identity(cookie);
    return execute(mode, () => {
      checkRateLimit("checkout:" + actor.user_id, 200, 60_000);
      return createOrder(
        z.uuid().parse(key),
        checkout.parse(body),
        actor.user_id,
      );
    });
  }

  @Post("orders/:id/:action")
  async update(
    @Headers("cookie") cookie: string,
    @Headers("x-pilot") mode: string,
    @Param("id") id: string,
    @Param("action") action: string,
    @Body() body: unknown,
  ) {
    const actor = await identity(cookie);
    return execute(mode, () => {
      checkRateLimit("order-action:" + actor.user_id, 80, 60_000);
      const meta =
        body && typeof body === "object" && Object.keys(body).length > 0
          ? actionMeta.parse(body)
          : undefined;
      return change(
        z.uuid().parse(id),
        actions.parse(action),
        actor.user_id,
        meta,
      );
    });
  }
}

@Module({ controllers: [Api] })
class App {}

async function main() {
  const fastify = new FastifyAdapter({ bodyLimit: 2200000 });
  fastify.getInstance().addHook("onSend", (_req, reply, payload, done) => {
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "same-origin");
    done(null, payload);
  });
  const app = await NestFactory.create(App, fastify);
  if (redis) {
    redis.on("error", () => console.error("Redis belum tersedia"));
    await redis.connect();
  }
  await app.listen(4210, redis ? "0.0.0.0" : "127.0.0.1");
  if (redis) return;
  async function tick() {
    try {
      await dispatch();
    } catch {
      console.error("Dispatch gagal");
    } finally {
      setTimeout(tick, 5000).unref();
    }
  }
  void tick();
}

void main();
