import { geminiWriter } from "./writer.ts";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pino from "pino";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readPackage, type Dataset } from "../scripts/import/read.ts";
import { createApp } from "./app.ts";
import type { Repository } from "./repository.ts";

const root = fileURLToPath(new URL("../../../data/", import.meta.url));
const origin = "http://localhost:5173";
let data: Dataset;
let repo: Repository;
const app = (options: Partial<Parameters<typeof createApp>[1]> = {}) =>
  createApp(repo, {
    webOrigin: origin,
    dataRoot: path.resolve(root),
    logger: pino({ enabled: false }),
    ...options,
  });
const september = "2025-09";
const aa = "/api/grants/GRANT_AA_2025";
beforeAll(() => {
  data = readPackage(root);
});
beforeEach(() => {
  repo = {
    schools: vi.fn(async () => data.schools),
    grants: vi.fn(async () => []),
    grantData: vi.fn(async () => data),
    media: vi.fn(
      async (id) =>
        data.assets.find(({ asset }) => asset.recordId === id)?.asset ?? null,
    ),
    dataHealth: vi.fn(async () => ({
      issueCounts: [{ code: "DATA_LABEL_MISMATCH", count: 2 }],
    })),
    actions: vi.fn(async () => []),
    createAction: vi.fn(async (input) => ({ id: 1, ...input })),
    updateAction: vi.fn(async () => null),
    saveReport: vi.fn(async () => 42),
    importData: vi.fn(async () => ({ rowsRead: 6963 })),
  };
});

describe("API", () => {
  it("keeps the school and attendance topic during a month follow-up", async () => {
    const client = request(app());
    const ask = (question: string, context = {}) =>
      client.post("/api/review/chat").send({ question, context }).expect(200);
    const first = (await ask("How was attendance at School AAKD in September?"))
      .body;
    expect(first.context).toMatchObject({
      school: "SYN-264-AAKD",
      month: "2025-09",
      topic: "attendance",
    });
    expect(first.answers[0].lines[0]).toContain("147 of 188");
    const follow = (await ask("What about August?", first.context)).body;
    expect(follow.context).toMatchObject({
      school: "SYN-264-AAKD",
      month: "2025-08",
      topic: "attendance",
    });
    expect(follow.answers[0].rows).toBe(1);
    expect(
      (await ask("Compare July and September", follow.context)).body.answers,
    ).toHaveLength(2);
  });
  it("resolves the previous month against the month named in the question", async () => {
    const { body } = await request(app())
      .post("/api/review/chat")
      .send({
        question: "Compare August with the previous month",
        context: { month: "2025-09" },
      })
      .expect(200);
    expect(body.answers.map((a: { month: string }) => a.month)).toEqual([
      "2025-07",
      "2025-08",
    ]);
  });
  it("clarifies unknown schools and periods and respects evidence scope", async () => {
    const client = request(app());
    for (const question of [
      "Attendance at School Missing",
      "Attendance in October 2025",
    ]) {
      const result = await client
        .post("/api/review/chat")
        .send({ question })
        .expect(200);
      expect(result.body.answers).toEqual([]);
      expect(result.body.message.length).toBeGreaterThan(0);
    }
    const result = await client
      .post("/api/review/chat")
      .send({ question: "Evidence for grade 6 in September" })
      .expect(200);
    expect(result.body.answers[0].lines.join(" ")).toContain(
      "unavailable by grade",
    );
    await client.post("/api/review/chat").send({ question: " " }).expect(400);
  });
  it("summarizes the import and compares each recorded grant month", async () => {
    const grants = Array.from(
      new Map(data.finances.map((row) => [row.grant.code, row])).values(),
    );
    vi.mocked(repo.grants).mockResolvedValue(
      grants.map(({ grant, coverage }) => ({ ...grant, districts: coverage })),
    );
    const { body } = await request(app())
      .get("/api/data-health/summary")
      .expect(200);
    expect(repo.dataHealth).toHaveBeenCalledWith(false);
    expect(body).toMatchObject({
      month: "2025-09",
      blocks: 395,
      lowSample: 211,
    });
    expect(body.reports).toHaveLength(9);
    for (const report of body.reports) expect(report.differences).toEqual([]);
  });
  it("serves health with a request ID, CORS allowlist and security headers", async () => {
    const client = request(app());
    const result = await client
      .get("/api/health")
      .set("Origin", origin)
      .expect(200);
    expect(result.body).toEqual({ status: "ok", service: "pbl-api" });
    expect(result.headers["x-request-id"]).toMatch(/^[a-f0-9-]{36}$/);
    expect(result.headers["x-content-type-options"]).toBe("nosniff");
    expect(result.headers["access-control-allow-origin"]).toBe(origin);
    const excluded = await client
      .get("/api/health")
      .set("Origin", "https://other.example")
      .expect(200);
    expect(excluded.headers["access-control-allow-origin"]).toBeUndefined();
    expect(repo.schools).not.toHaveBeenCalled();
  });

  it("returns metadata and September golden numbers from the primary rows", async () => {
    const client = request(app());
    const meta = await client.get("/api/meta/filters").expect(200);
    expect(meta.body.months).toEqual(["2025-07", "2025-08", september]);
    expect(meta.body.districts).toHaveLength(38);
    expect(meta.body.isSynthetic).toBe(true);
    const { body } = await client
      .get("/api/review/kpis")
      .query({ month: september })
      .expect(200);
    expect(body.kpis).toMatchObject({
      schools: 2300,
      enrollment: 402142,
      participation: { count: 2119 },
      evidence: { count: 1734 },
      attendance: { count: 487336 },
    });
    expect(body.change.participation.count).toBe(220);
  });

  it("filters trend, retains small blocks in geo data and excludes them from rankings", async () => {
    const client = request(app());
    const trend = await client
      .get("/api/review/trend")
      .query({ district: "District T", grade: "6", subject: "Math" })
      .expect(200);
    expect(trend.body.trend).toHaveLength(3);
    expect(trend.body.trend[0].kpis.evidence).toBeNull();
    const query = { month: september, level: "block", district: "District T" };
    const { body } = await client
      .get("/api/review/geo")
      .query(query)
      .expect(200);
    expect(
      body.geographies.some((item: { lowSample: boolean }) => item.lowSample),
    ).toBe(true);
    expect(
      body.ranked.every((item: { lowSample: boolean }) => !item.lowSample),
    ).toBe(true);
    const { body: ranked } = await client
      .get("/api/review/priorities")
      .query({ ...query, includeLowSample: "true" })
      .expect(200);
    expect(ranked.priorities).toHaveLength(body.geographies.length);
    const explain = await client
      .get("/api/review/explain")
      .query({ ...query, key: body.geographies[0].name })
      .expect(200);
    expect(explain.body.risk.drivers).toHaveLength(3);
  });

  it("returns review facts and the requested review date", async () => {
    const { body } = await request(app())
      .get("/api/review/summary")
      .query({ month: september, district: "District T", asOf: "2025-10-03" })
      .expect(200);
    expect(body.asOf).toBe("2025-10-03");
    expect(body.ledger[0]).toMatchObject({
      asOf: body.asOf,
      label: "Schools in scope",
    });
  });

  it("reconciles AA facts and saves a deterministic draft when AI is requested", async () => {
    const client = request(app());
    await client.get("/api/grants").expect(200, { grants: [] });
    const { body } = await client
      .get(`${aa}/facts`)
      .query({ month: september })
      .expect(200);
    expect(body.reconciliation.matches).toBe(true);
    expect(body.facts.kpis.attendance.count).toBe(137517);
    expect(body.facts.risk.band).toBe("At Risk");
    const report = await client
      .post(`${aa}/report`)
      .send({ month: september, mode: "ai" })
      .expect(201);
    expect(report.body).toMatchObject({
      id: 42,
      mode: "deterministic",
      fallbackReason: "AI_DISABLED",
    });
    expect(repo.saveReport).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "deterministic",
        factSnapshot: body.facts.ledger,
      }),
    );
    await client
      .get("/api/grants/unknown/facts")
      .query({ month: september })
      .expect(404);
  });

  it("serves indexed PNGs with a Synthetic header and hides unknown assets", async () => {
    const client = request(app());
    const image = await client
      .get("/api/media/NEWS_AA_01")
      .expect(200)
      .expect("Content-Type", /png/);
    expect(image.headers["x-synthetic"]).toBe("true");
    expect(Buffer.isBuffer(image.body)).toBe(true);
    await client.get("/api/media/unknown").expect(404);
  });

  it("validates action writes and exposes data health", async () => {
    const client = request(app());
    const payload = {
      scopeType: "district",
      scopeKey: "District T",
      month: september,
      title: "Review attendance",
      ownerRole: "Program Manager",
      priority: "high",
      dueDate: "2025-10-03",
      status: "open",
      linkedMetric: "attendance",
      linkedFactId: "review.example.attendance",
      createdBy: "Reviewer",
    };
    await client.post("/api/actions").send(payload).expect(201);
    expect(repo.createAction).toHaveBeenCalledWith({
      ...payload,
      dueDate: new Date("2025-10-03T00:00:00Z"),
    });
    await client
      .get("/api/actions")
      .query({ month: september, status: "open" })
      .expect(200);
    expect(repo.actions).toHaveBeenCalledWith({
      month: september,
      status: "open",
    });
    await client.patch("/api/actions/1").send({}).expect(400);
    await client.patch("/api/actions/1").send({ status: "done" }).expect(404);
    expect(repo.updateAction).toHaveBeenCalledWith(1, { status: "done" });
    const health = await client.get("/api/data-health").expect(200);
    expect(health.body.issueCounts[0].count).toBe(2);
  });

  it("requires the configured import key before reaching the importer", async () => {
    const client = request(app({ importKey: "local-test-key" }));
    await request(app()).post("/api/admin/import").expect(503);
    await client.post("/api/admin/import").expect(401);
    await client
      .post("/api/admin/import")
      .set("X-API-Key", "invalid")
      .expect(401);
    expect(repo.importData).not.toHaveBeenCalled();
    await client
      .post("/api/admin/import")
      .set("X-API-Key", "local-test-key")
      .expect(200, { rowsRead: 6963 });
    expect(repo.importData).toHaveBeenCalledOnce();
  });

  it("returns a standard error for invalid inputs, unrecognized routes and internal failures", async () => {
    const client = request(app());
    for (const query of [
      { month: "2025-13" },
      { month: september, grade: "9" },
      { month: [september, september] },
    ]) {
      const { body } = await client
        .get("/api/review/kpis")
        .query(query)
        .expect(400);
      expect(body.error.code).toBe("VALIDATION_ERROR");
    }
    await client.post("/api/actions").type("json").send("{").expect(400);
    await client.get("/api/no-such-route").expect(404);
    vi.mocked(repo.schools).mockRejectedValueOnce(new Error("internal detail"));
    const { body } = await client
      .get("/api/review/kpis")
      .query({ month: september })
      .expect(500);
    expect(body).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "Request could not be completed.",
      },
    });
  });

  it("rate limits requests with the standard error shape", async () => {
    const client = request(app({ rateLimitMax: 1 }));
    await client.get("/api/health").expect(200);
    const { body } = await client.get("/api/health").expect(429);
    expect(body.error.code).toBe("RATE_LIMITED");
  });
});

it("uses grounded AI output, rejects an invented figure and records provider fallback", async () => {
  const writer = vi.fn<NonNullable<Parameters<typeof createApp>[1]["writer"]>>(
    async (ledger) => {
      const chosen = ["risk", "attendance_rate", "utilization"].map((key) => {
        const fact = ledger.find((f) => f.id.endsWith(`.${key}`));
        if (!fact) throw new Error("Missing fixture fact");
        const value =
          fact.unit === "fraction"
            ? `${(Number(fact.value) * 100).toFixed(1)}%`
            : fact.value;
        return { text: `${fact.label}: ${value}.`, factIds: [fact.id] };
      });
      return { paragraphs: chosen };
    },
  );
  const client = request(app({ writer }));
  const generate = () =>
    client
      .post(`${aa}/report`)
      .send({ month: september, mode: "ai" })
      .expect(201);
  await client
    .post(`${aa}/report`)
    .send({ month: september, mode: "deterministic" })
    .expect(201);
  expect(writer).not.toHaveBeenCalled();
  const accepted = (await generate()).body;
  expect(accepted.mode).toBe("ai");
  expect(accepted.text).toContain("59.5%");
  writer.mockResolvedValueOnce({
    paragraphs: [
      {
        text: accepted.text.split("\n\n").join(" ").replace("59.5%", "987.6%"),
        factIds: accepted.factIds,
      },
    ],
  });
  const rejected = (await generate()).body;
  expect(rejected).toMatchObject({
    mode: "deterministic",
    fallbackReason: "UNSUPPORTED_NARRATIVE",
  });
  expect(rejected.text).not.toContain("987.6");
  expect(repo.saveReport).toHaveBeenLastCalledWith(
    expect.objectContaining({
      validationResult: expect.objectContaining({
        fallbackReason: "UNSUPPORTED_NARRATIVE",
      }),
    }),
  );
  writer.mockRejectedValueOnce(new Error("Provider unavailable"));
  expect((await generate()).body.fallbackReason).toBe("PROVIDER_ERROR");
});

it("sends the selected ledger to Gemini and parses its JSON response", async () => {
  const ledger = [
    {
      id: "grant.AA.month.risk",
      label: "Overall risk",
      value: "At Risk",
      unit: "band",
      formula: "Weakest band",
      source: "Primary rows",
      rowCount: 661,
      asOf: "2025-09-30",
    },
  ];
  const output = {
    paragraphs: [{ text: "Overall risk: At Risk.", factIds: [ledger[0].id] }],
  };
  const transport = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      candidates: [
        {
          finishReason: "STOP",
          content: { parts: [{ text: JSON.stringify(output) }] },
        },
      ],
    }),
  );
  try {
    expect(await geminiWriter("test-key", "test-model")(ledger)).toEqual(
      output,
    );
    const [url, init] = transport.mock.calls[0];
    expect(String(url)).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent",
    );
    const body = JSON.parse(String(init?.body));
    expect(JSON.parse(body.contents[0].parts[0].text)).toEqual(ledger);
    expect(body.generationConfig.temperature).toBe(0);
  } finally {
    transport.mockRestore();
  }
});
