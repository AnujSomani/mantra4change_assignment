import { writeReport, type Writer } from "./writer.ts";
import { bands } from "../../../packages/engine/config.ts";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import path from "node:path";
import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import pino from "pino";
import { ZodError } from "zod";
import {
  buildGrantFacts,
  buildReviewSummary,
  compareMonths,
  computeKpis,
  previousMonth,
  prioritise,
  reconcileGrant,
  rollupByGeo,
} from "../../../packages/engine/index.ts";
import type { Repository } from "./repository.ts";
import { answerReview, chatRequest } from "./review-chat.ts";
import * as input from "./validation.ts";

class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type Options = {
  writer?: Writer;
  webOrigin: string;
  dataRoot: string;
  importKey?: string;
  reviewAsOf?: string;
  logger?: pino.Logger;
  rateLimitMax?: number;
};

function missing(message: string): never {
  throw new ApiError(404, "NOT_FOUND", message);
}

function sameKey(a: string, b: string) {
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(a), hash(b));
}

export function createApp(repo: Repository, options: Options) {
  const app = express();
  const logger = options.logger ?? pino();
  const asOf = (month: string, supplied?: string) =>
    input.reviewDate(month, supplied, options.reviewAsOf);
  const mediaRoot = path.resolve(
    options.dataRoot,
    "03_Grant_Reporting_Evidence",
    "images",
  );

  app.disable("x-powered-by");
  app.use((req, res, next) => {
    const requestId = randomUUID();
    const start = Date.now();
    res.setHeader("X-Request-Id", requestId);
    res.on("finish", () => {
      logger.info(
        {
          requestId,
          method: req.method,
          route: req.route?.path,
          status: res.statusCode,
          durationMs: Date.now() - start,
        },
        "Request completed",
      );
    });
    next();
  });
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) =>
        callback(null, origin === options.webOrigin),
      exposedHeaders: ["X-Request-Id", "X-Synthetic"],
    }),
  );
  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: options.rateLimitMax ?? 120,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      handler: (_req, _res, next) =>
        next(new ApiError(429, "RATE_LIMITED", "Retry in a minute.")),
    }),
  );
  app.use(express.json({ limit: "32kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", service: "pbl-api" });
  });

  app.get("/api/meta/filters", async (_req, res) => {
    const [rows, grants] = await Promise.all([repo.schools(), repo.grants()]);
    const months = new Set<string>();
    const blocksByDistrict = new Map<string, Set<string>>();
    for (const row of rows) {
      months.add(row.response.month);
      const blocks =
        blocksByDistrict.get(row.districtName) ?? new Set<string>();
      blocks.add(row.blockName);
      blocksByDistrict.set(row.districtName, blocks);
    }
    const districts = [...blocksByDistrict.keys()].sort();
    res.json({
      months: [...months].sort(),
      districts,
      blocksByDistrict: Object.fromEntries(
        [...blocksByDistrict].map(([key, names]) => [key, [...names].sort()]),
      ),
      grades: [6, 7, 8],
      subjects: ["Science", "Math"],
      grants,
      isSynthetic: true,
      aiAvailable: Boolean(options.writer),
    });
  });

  app.post("/api/review/chat", async (req, res) => {
    const request = chatRequest.parse(req.body);
    res.json(answerReview(await repo.schools(), request));
  });
  app.get("/api/review/chat/schools", async (_req, res) => {
    const schools = new Map<string, string>();
    for (const { name, response } of await repo.schools())
      schools.set(response.schoolCode, name ?? response.schoolCode);
    res.json(
      Array.from(schools, ([code, name]) => ({ code, name })).sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
    );
  });
  app.get("/api/review/kpis", async (req, res) => {
    const filters = input.filters.parse(req.query);
    const rows = await repo.schools();
    const kpis = computeKpis(rows, filters);
    const previous = computeKpis(rows, {
      ...filters,
      month: previousMonth(filters.month),
    });
    res.json({ filters, kpis, change: compareMonths(kpis, previous) });
  });

  app.get("/api/review/trend", async (req, res) => {
    const { month, ...scope } = input.scope
      .extend({ month: input.month.optional() })
      .parse(req.query);
    const rows = await repo.schools();
    const months = [...new Set(rows.map((row) => row.response.month))].sort();
    res.json({
      trend: months
        .filter((value) => !month || value <= month)
        .map((value) => {
          const kpis = computeKpis(rows, { ...scope, month: value });
          const previous = computeKpis(rows, {
            ...scope,
            month: previousMonth(value),
          });
          return { month: value, kpis, change: compareMonths(kpis, previous) };
        }),
    });
  });

  app.get("/api/review/geo", async (req, res) => {
    const { level, sort, includeLowSample, ...filters } = input.geo.parse(
      req.query,
    );
    const geographies = rollupByGeo(await repo.schools(), level, filters);
    const ranked = prioritise(geographies, includeLowSample);
    if (sort === "name") ranked.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "best" || sort === "worst") {
      const scale = new Map(bands.map(({ name }, index) => [name, index]));
      const order = sort === "best" ? -1 : 1;
      ranked.sort((a, b) => {
        if (a.risk.band === null)
          return b.risk.band === null ? a.name.localeCompare(b.name) : 1;
        if (b.risk.band === null) return -1;
        return (
          order *
            ((scale.get(a.risk.band) ?? 0) - (scale.get(b.risk.band) ?? 0)) ||
          a.name.localeCompare(b.name)
        );
      });
    }
    res.json({ geographies, ranked });
  });

  app.get("/api/review/explain", async (req, res) => {
    const { level, key, ...filters } = input.explanation.parse(req.query);
    const [result] = rollupByGeo(await repo.schools(), level, {
      ...filters,
      [level]: key,
    });
    res.json(
      result ?? missing("Geography has no school records in this scope."),
    );
  });

  app.get("/api/review/priorities", async (req, res) => {
    const { level, includeLowSample, ...filters } = input.geo
      .omit({ sort: true })
      .parse(req.query);
    const geographies = rollupByGeo(await repo.schools(), level, filters);
    res.json({ priorities: prioritise(geographies, includeLowSample) });
  });

  app.get("/api/review/summary", async (req, res) => {
    const { asOf: supplied, ...filters } = input.review.parse(req.query);
    res.json(
      buildReviewSummary(
        await repo.schools(),
        filters,
        asOf(filters.month, supplied),
      ),
    );
  });

  app.get("/api/grants", async (_req, res) => {
    res.json({ grants: await repo.grants() });
  });

  async function grantMonth(code: string, month: string, supplied?: string) {
    const data = await repo.grantData(code);
    if (
      !data.finances.some(
        ({ line }) => line.grantCode === code && line.month === month,
      )
    ) {
      missing("Grant has no finance records for this month.");
    }
    const facts = buildGrantFacts(data, code, month, asOf(month, supplied));
    return { facts, reconciliation: reconcileGrant(data, code, month) };
  }

  app.get("/api/grants/:code/facts", async (req, res) => {
    const code = input.code.parse(req.params.code);
    const { month, asOf: supplied } = input.grantQuery.parse(req.query);
    res.json(await grantMonth(code, month, supplied));
  });

  app.post("/api/grants/:code/report", async (req, res) => {
    const grantCode = input.code.parse(req.params.code);
    const {
      month,
      mode: requestedMode,
      asOf: supplied,
    } = input.reportInput.parse(req.body);
    const { facts } = await grantMonth(grantCode, month, supplied);
    const { report, fallbackReason } = await writeReport(
      facts,
      requestedMode,
      options.writer,
    );
    const id = await repo.saveReport({
      grantCode,
      month,
      mode: report.mode,
      text: report.text,
      factSnapshot: facts.ledger,
      validationResult: {
        factIds: report.factIds,
        requestedMode,
        fallbackReason,
      },
    });
    res.status(201).json({
      id,
      ...report,
      requestedMode,
      fallbackReason,
      ledger: facts.ledger,
    });
  });

  app.get("/api/media/:recordId", async (req, res, next) => {
    const recordId = input.code.parse(req.params.recordId);
    const media = await repo.media(recordId);
    const match = media && /^images\/([\w-]+\.png)$/i.exec(media.relativePath);
    if (!match) return missing("Media image not found.");
    res.set("X-Synthetic", String(media.isSynthetic));
    res.set("Cross-Origin-Resource-Policy", "cross-origin");
    res.sendFile(match[1], { root: mediaRoot, dotfiles: "deny" }, (error) => {
      if (error) next(error);
    });
  });

  app.get("/api/data-health/summary", async (_req, res) => {
    const [audit, rows, grants] = await Promise.all([
      repo.dataHealth(false),
      repo.schools(),
      repo.grants(),
    ]);
    const month = rows.reduce(
      (latest, row) =>
        row.response.month > latest ? row.response.month : latest,
      "",
    );
    const blocks = month ? rollupByGeo(rows, "block", { month }) : [];
    const reports = await Promise.all(
      grants.map(async ({ code }) => {
        const data = await repo.grantData(code);
        return data.reports
          .filter(({ report }) => report.grantCode === code)
          .map(({ report }) => ({
            code,
            month: report.month,
            differences: reconcileGrant(data, code, report.month).differences,
          }))
          .sort((a, b) => a.month.localeCompare(b.month));
      }),
    );
    res.json({
      audit,
      month,
      blocks: blocks.length,
      lowSample: blocks.filter((b) => b.lowSample).length,
      reports: reports.flat(),
    });
  });

  app.get("/api/data-health", async (_req, res) => {
    res.json(await repo.dataHealth());
  });
  app.get("/api/actions", async (req, res) => {
    res.json({
      actions: await repo.actions(input.actionQuery.parse(req.query)),
    });
  });
  app.post("/api/actions", async (req, res) => {
    res.status(201).json(await repo.createAction(input.action.parse(req.body)));
  });
  app.patch("/api/actions/:id", async (req, res) => {
    const id = input.id.parse(req.params.id);
    const row = await repo.updateAction(id, input.patchAction.parse(req.body));
    res.json(row ?? missing("Action not found."));
  });

  app.post("/api/admin/import", async (req, res) => {
    if (!options.importKey)
      throw new ApiError(503, "IMPORT_DISABLED", "Admin import is disabled.");
    if (!sameKey(req.get("X-API-Key") ?? "", options.importKey)) {
      throw new ApiError(
        401,
        "UNAUTHORIZED",
        "A valid admin API key is required.",
      );
    }
    res.json(await repo.importData());
  });

  app.use((_req, _res, next) =>
    next(new ApiError(404, "NOT_FOUND", "Route not found.")),
  );

  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    let failure: ApiError;
    if (error instanceof ApiError) failure = error;
    else if (error instanceof ZodError) {
      const issue = error.issues[0];
      const field = issue.path.join(".");
      failure = new ApiError(
        400,
        "VALIDATION_ERROR",
        field ? `Invalid ${field}.` : "Invalid request.",
      );
    } else if (error.status === 404 || error.code === "ENOENT") {
      failure = new ApiError(404, "NOT_FOUND", "Resource not found.");
    } else if (error.status === 413) {
      failure = new ApiError(
        413,
        "PAYLOAD_TOO_LARGE",
        "Request body exceeds the size limit.",
      );
    } else if (error.status === 400) {
      failure = new ApiError(400, "VALIDATION_ERROR", "Invalid request.");
    } else {
      logger.error(
        {
          requestId: res.getHeader("X-Request-Id"),
          type: error instanceof Error ? error.name : "Unknown",
        },
        "Request failed",
      );
      failure = new ApiError(
        500,
        "INTERNAL_ERROR",
        "Request could not be completed.",
      );
    }
    res
      .status(failure.status)
      .json({ error: { code: failure.code, message: failure.message } });
  };
  app.use(handleError);
  return app;
}
