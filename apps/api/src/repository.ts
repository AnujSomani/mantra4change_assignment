import { cachedRead } from "./cache.ts";
import type { ActionItem, PrismaClient } from "../generated/prisma/client.ts";
import { z } from "zod";
import type { GrantData, SchoolRow } from "../../../packages/engine/index.ts";
import { readPackage } from "../scripts/import/read.ts";
import { store } from "../scripts/import/store.ts";

export type ActionInput = Omit<ActionItem, "id">;
export type GrantInfo = {
  code: string;
  name: string;
  donor: string;
  periodStart: Date;
  periodEnd: Date;
  districts: string[];
};

export interface Repository {
  schools(): Promise<readonly SchoolRow[]>;
  grants(): Promise<GrantInfo[]>;
  grantData(code: string): Promise<GrantData>;
  media(
    recordId: string,
  ): Promise<{ relativePath: string; isSynthetic: boolean } | null>;
  dataHealth(includeDetails?: boolean): Promise<unknown>;
  actions(
    filters: Partial<
      Pick<ActionInput, "month" | "scopeType" | "scopeKey" | "status">
    >,
  ): Promise<ActionItem[]>;
  createAction(input: ActionInput): Promise<ActionItem>;
  updateAction(
    id: number,
    input: Partial<ActionInput>,
  ): Promise<ActionItem | null>;
  saveReport(draft: {
    grantCode: string;
    month: string;
    mode: string;
    text: string;
    factSnapshot: GrantFacts;
    validationResult: {
      factIds: string[];
      requestedMode: string;
      fallbackReason: string | null;
    };
  }): Promise<number>;
  importData(): Promise<unknown>;
}
type GrantFacts = ReturnType<
  typeof import("../../../packages/engine/index.ts").buildGrantFacts
>["ledger"];

const stats = z.object({
  sampledSchools: z.number().int(),
  completed: z.number().int(),
  completionRate: z.number(),
  withEvidence: z.number().int(),
  evidenceRate: z.number(),
  enrollment: z.number().int(),
  attendance: z.number().int(),
  attendanceRate: z.number(),
  riskStatus: z.enum(["On Track", "Behind", "At Risk", "Critical"]),
});

function readStats(value: unknown) {
  const result = stats.safeParse(value);
  if (!result.success)
    throw new Error("Stored grant performance data is invalid.");
  return result.data;
}

export function createRepository(
  db: PrismaClient,
  dataRoot: string,
): Repository {
  const schoolSnapshot = cachedRead(async () => {
    type FlatRow = SchoolRow["response"] & {
      name: string;
      districtName: string;
      blockName: string;
    };
    const rows = await db.$queryRaw<FlatRow[]>`
      SELECT s.name, b."districtName", s."blockName", r."schoolCode", r.month,
             r.conducted, r."evidenceSubmitted",
             r.enr6, r.s6, r.m6, r.enr7, r.s7, r.m7, r.enr8, r.s8, r.m8
      FROM "MonthlyResponse" r
      JOIN "School" s ON s.code = r."schoolCode"
      JOIN "Block" b ON b.name = s."blockName"
      ORDER BY r.month, r."schoolCode"
    `;
    return rows.map(({ name, districtName, blockName, ...response }) => ({
      name,
      districtName,
      blockName,
      response,
    }));
  }, 60_000);
  const grantList = cachedRead(async () => {
    const rows = await db.grant.findMany({
      include: { districts: { orderBy: { districtName: "asc" } } },
      orderBy: { code: "asc" },
    });
    return rows.map(({ districts, ...grant }) => ({
      ...grant,
      districts: districts.map(({ districtName }) => districtName),
    }));
  }, 60_000);
  return {
    schools: schoolSnapshot.read,
    grants: grantList.read,
    async grantData(code) {
      const [schoolRows, grant] = await Promise.all([
        schoolSnapshot.read(),
        db.grant.findUnique({
          where: { code },
          include: {
            districts: true,
            finance: { orderBy: [{ month: "asc" }, { budgetLine: "asc" }] },
            reports: true,
            media: true,
          },
        }),
      ]);
      if (!grant) return { schools: [], finances: [], reports: [], assets: [] };
      return {
        schools: schoolRows,
        finances: grant.finance.map((line) => ({
          grant: {
            code,
            periodStart: grant.periodStart,
            periodEnd: grant.periodEnd,
          },
          coverage: grant.districts.map(({ districtName }) => districtName),
          line,
        })),
        reports: grant.reports.map((report) => ({
          report: {
            ...report,
            providedStats: readStats(report.providedStats),
          },
        })),
        assets: grant.media.map((asset) => ({ asset })),
      };
    },
    media: (recordId) => db.mediaAsset.findUnique({ where: { recordId } }),
    async dataHealth(includeDetails = true) {
      const latest = await db.importRun.findFirst({ orderBy: { id: "desc" } });
      if (!latest) return { latest: null, issueCounts: [], issues: [] };
      const where = { runId: latest.id };
      const [groups, issues] = await Promise.all([
        db.dataQualityIssue.groupBy({
          by: ["code", "severity"],
          where,
          _count: { _all: true },
          orderBy: [{ code: "asc" }, { severity: "asc" }],
        }),
        includeDetails
          ? db.dataQualityIssue.findMany({ where, orderBy: { id: "asc" } })
          : [],
      ]);
      return {
        latest,
        issueCounts: groups.map(({ code, severity, _count }) => ({
          code,
          severity,
          count: _count._all,
        })),
        issues,
      };
    },
    actions: (where) =>
      db.actionItem.findMany({
        where,
        orderBy: [{ dueDate: "asc" }, { id: "asc" }],
      }),
    createAction: (data) => db.actionItem.create({ data }),
    async updateAction(id, data) {
      const [row] = await db.actionItem.updateManyAndReturn({
        where: { id },
        data,
      });
      return row ?? null;
    },
    async saveReport(data) {
      const draft = await db.reportDraft.create({ data, select: { id: true } });
      return draft.id;
    },
    async importData() {
      const data = readPackage(dataRoot);
      const result = await db.$transaction((tx) => store(tx, data), {
        timeout: 180000,
        maxWait: 30000,
      });
      schoolSnapshot.clear();
      grantList.clear();
      return result;
    },
  };
}
