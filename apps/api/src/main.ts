import "reflect-metadata";
import { privateFile } from "../../../packages/modules/media";
import {
  StreamableFile,
  Res,
  Req,
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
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
  runWorkerCycle,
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
  factorAction,
  factorConfigured,
} from "../../../packages/modules/factors";
import {
  operatorOverview,
  updateProfile,
} from "../../../packages/modules/review";
import {
  checkRateLimit,
  TooManyRequests,
} from "../../../packages/modules/rate-limit";
import {
  buyerOrders,
  historyQuery,
} from "../../../packages/modules/order-history";
import { createClient } from "redis";
import {
  regionalAction,
  regionalOverview,
} from "../../../packages/modules/regional";
import { catalogQuery, searchCatalog } from "../../../packages/modules/catalog";
import { auditQuery, listAuditLogs } from "../../../packages/modules/audit";
import {
  apiBindHost,
  apiBindPort,
  cookieSecureFlag,
  LATEST_MIGRATION,
  providerReadiness,
  redisConnectionUrl,
} from "../../../packages/modules/config";
import {
  processDokuWebhook,
  ProviderNotConfigured,
  WebhookUnauthorized,
} from "../../../packages/modules/providers";

const redisUrl = redisConnectionUrl();
const redis = redisUrl
  ? createClient({ url: redisUrl, disableOfflineQueue: true })
  : null;

function sessionCookie(token: string) {
  return (
    cookieName +
    "=" +
    token +
    "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" +
    (token ? 604800 : 0) +
    (cookieSecureFlag() ? "; Secure" : "")
  );
}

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
      !(
        await pool.query("SELECT 1 FROM pilot_migrations WHERE version=$1", [
          LATEST_MIGRATION,
        ])
      ).rowCount
    )
      throw new HttpException("Migrasi diperlukan", 503);
    if (redis && (!redis.isReady || !(await redis.get("pilot:dispatch"))))
      throw new HttpException("Worker belum siap", 503);
    return {
      status: "ok",
      migration: LATEST_MIGRATION,
      worker: redis ? "separate" : "inline",
      providers: providerReadiness(),
    };
  }

  @Post("webhooks/doku")
  @Header("Cache-Control", "no-store")
  async dokuWebhook(
    @Req()
    req: {
      headers: Record<string, string | string[] | undefined>;
      rawBody?: Buffer | string;
    },
    @Body() body: unknown,
  ) {
    try {
      checkRateLimit("webhook:doku", 120, 60_000);
      const rawBody = Buffer.isBuffer(req.rawBody)
        ? req.rawBody.toString("utf8")
        : typeof req.rawBody === "string"
          ? req.rawBody
          : typeof body === "string"
            ? body
            : JSON.stringify(body ?? {});
      return await processDokuWebhook({
        headers: req.headers,
        rawBody,
        requestTarget: "/api/v1/webhooks/doku",
      });
    } catch (e) {
      if (e instanceof ProviderNotConfigured)
        throw new HttpException(e.message, 503);
      if (e instanceof WebhookUnauthorized)
        throw new HttpException(e.message, 401);
      if (e instanceof TooManyRequests) throw new HttpException(e.message, 429);
      if (e instanceof z.ZodError)
        throw new HttpException("Payload webhook tidak valid", 422);
      if (e instanceof Conflict) throw new HttpException(e.message, 409);
      throw e;
    }
  }

  @Get("audit")
  @Header("Cache-Control", "private, no-store")
  async audit(@Headers("cookie") cookie: string, @Query() raw: unknown) {
    const actor = await identity(cookie);
    try {
      checkRateLimit("audit:" + actor.user_id, 60, 60_000);
      const query = auditQuery.safeParse(raw);
      if (!query.success)
        throw new HttpException("Filter audit tidak valid", 422);
      return await listAuditLogs(actor, query.data);
    } catch (e) {
      if (e instanceof TooManyRequests) throw new HttpException(e.message, 429);
      if (e instanceof Conflict) throw new ForbiddenException(e.message);
      throw e;
    }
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

  @Get("regional")
  @Header("Cache-Control", "private, no-store")
  async regional(@Headers("cookie") cookie: string) {
    const actor = await identity(cookie);
    if (!actor.verified) throw new ForbiddenException();
    return regionalOverview(actor.user_id);
  }

  @Post("regional")
  async regionalCommand(
    @Headers("cookie") cookie: string,
    @Headers("x-pilot") mode: string,
    @Headers("idempotency-key") key: string,
    @Body() body: unknown,
  ) {
    const actor = await identity(cookie);
    if (!actor.verified) throw new ForbiddenException();
    return execute(mode, () => {
      checkRateLimit("regional:" + actor.user_id, 20, 60_000);
      return regionalAction(actor.user_id, z.uuid().parse(key), body);
    });
  }

  @Post("factors")
  @Header("Cache-Control", "private, no-store")
  async factors(
    @Headers("cookie") cookie: string,
    @Headers("x-pilot") mode: string,
    @Body() body: unknown,
  ) {
    const actor = await identity(cookie);
    if (!actor.verified) throw new ForbiddenException();
    return execute(mode, () => {
      checkRateLimit("factors:" + actor.user_id, 10, 60000);
      return factorAction(cookie, body);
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
      if (step === "options")
        return options(cookie, action, actor.user_id, body);
      if (step !== "finish")
        throw new HttpException("Tahap tidak dikenal", 404);
      const token = await finish(cookie, action, body);
      response.header("Set-Cookie", sessionCookie(token));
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
        response.header("Set-Cookie", sessionCookie(token));
        actor = await identity(cookieName + "=" + token);
      }
      actor.factorConfigured = factorConfigured;
      if (actor.operator) {
        const overview = await operatorOverview();
        Object.assign(actor, overview, { providers: providerReadiness() });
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

  @Get("catalog/search")
  @Header("Cache-Control", "no-store")
  async search(@Query() raw: unknown) {
    const query = catalogQuery.safeParse(raw);
    if (!query.success)
      throw new HttpException("Filter katalog tidak valid", 422);
    return searchCatalog(query.data);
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
  async orders(@Headers("cookie") cookie: string, @Query() raw: unknown) {
    const actor = await identity(cookie);
    const query = historyQuery.safeParse(raw);
    if (!query.success)
      throw new HttpException("Filter riwayat tidak valid", 422);
    return buyerOrders(actor.user_id, query.data);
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
      const meta = actionMeta.parse(body);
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
  const instance = fastify.getInstance();
  instance.addHook("onSend", (_req, reply, payload, done) => {
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "same-origin");
    if (cookieSecureFlag()) {
      reply.header(
        "Strict-Transport-Security",
        "max-age=31536000; includeSubDomains",
      );
    }
    done(null, payload);
  });
  // Preserve exact raw JSON bytes for DOKU webhook HMAC-SHA256 verification.
  const app = await NestFactory.create(App, fastify, { rawBody: true });
  if (redis) {
    redis.on("error", () => console.error("Redis belum tersedia"));
    await redis.connect();
  }
  await app.listen(apiBindPort(), apiBindHost());
  if (redis) return;
  async function tick() {
    try {
      await runWorkerCycle();
    } catch {
      console.error("Dispatch gagal");
    } finally {
      setTimeout(tick, 5000).unref();
    }
  }
  void tick();
}

void main();
