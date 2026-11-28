import { parseMilestones } from "../../../../packages/shared/milestones.ts";
import { Prisma } from "../../generated/prisma/client.ts";
import type { Dataset } from "./read.ts";

type Tx = Prisma.TransactionClient;
type Cell = string | number | boolean | Date;
type Row = Record<string, Cell>;

// Identifiers come from the fixed model and property names below. CSV values
// are always passed as bound parameters. Batching avoids one Neon trip per school.
async function upsertRows(tx: Tx, table: string, keys: string[], rows: Row[]) {
  if (!rows.length) return;
  const columns = Object.keys(rows[0]);
  const identifier = (key: string) => Prisma.raw(`"${key}"`);
  const changes = columns
    .filter((c) => !keys.includes(c))
    .map((c) => Prisma.sql`${identifier(c)} = EXCLUDED.${identifier(c)}`);
  const action = changes.length
    ? Prisma.sql`UPDATE SET ${Prisma.join(changes)}`
    : Prisma.sql`NOTHING`;
  for (let i = 0; i < rows.length; i += 250) {
    const values = rows
      .slice(i, i + 250)
      .map((row) => Prisma.sql`(${Prisma.join(columns.map((c) => row[c]))})`);
    await tx.$executeRaw`INSERT INTO ${identifier(table)} (${Prisma.join(columns.map(identifier))})
      VALUES ${Prisma.join(values)} ON CONFLICT (${Prisma.join(keys.map(identifier))}) DO ${action}`;
  }
}
function indexRows<T>(
  rows: T[],
  key: (r: T) => string,
  allowIdentical = false,
) {
  const result = new Map<string, T>();
  for (const row of rows) {
    const id = key(row);
    if (
      result.has(id) &&
      !(
        allowIdentical && JSON.stringify(result.get(id)) === JSON.stringify(row)
      )
    )
      throw new Error(`Duplicate or conflicting source key: ${id}`);
    result.set(id, row);
  }
  return result;
}
export async function store(tx: Tx, data: Dataset) {
  // Serialize seed runs for this application until the transaction commits.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(61723891)`;
  const responses = data.schools.map((s) => s.response);
  indexRows(responses, (r) => JSON.stringify([r.schoolCode, r.month]));
  const schools = indexRows(
    data.schools.map((s) => ({
      code: s.response.schoolCode,
      name: s.name,
      blockName: s.blockName,
    })),
    (s) => s.code,
    true,
  );
  const blocks = indexRows(
    data.schools.map((s) => ({
      name: s.blockName,
      districtName: s.districtName,
    })),
    (b) => b.name,
    true,
  );
  const districts = new Set(data.schools.map((s) => s.districtName));
  const grants = indexRows(
    data.finances.map((f) => ({ grant: f.grant, coverage: f.coverage })),
    (g) => g.grant.code,
    true,
  );
  const reports = indexRows(data.reports, (r) =>
    JSON.stringify([r.report.grantCode, r.report.month]),
  );
  indexRows(data.finances, (f) =>
    JSON.stringify([f.line.grantCode, f.line.month, f.line.budgetLine]),
  );
  indexRows(data.assets, (m) => m.asset.recordId);

  await upsertRows(
    tx,
    "District",
    ["name"],
    Array.from(districts, (name) => ({ name })),
  );
  await upsertRows(tx, "Block", ["name"], Array.from(blocks.values()));
  await upsertRows(tx, "School", ["code"], Array.from(schools.values()));
  await upsertRows(tx, "MonthlyResponse", ["schoolCode", "month"], responses);
  await upsertRows(
    tx,
    "Grant",
    ["code"],
    Array.from(grants.values(), (g) => g.grant),
  );
  for (const { grant, coverage } of grants.values()) {
    await tx.grantDistrict.deleteMany({ where: { grantCode: grant.code } });
    await tx.grantDistrict.createMany({
      data: coverage.map((districtName) => ({
        grantCode: grant.code,
        districtName,
      })),
    });
  }
  await upsertRows(
    tx,
    "FinanceLine",
    ["grantCode", "month", "budgetLine"],
    data.finances.map((f) => f.line),
  );
  for (const { report, donor, name, coverage } of reports.values()) {
    const grant = grants.get(report.grantCode);
    if (
      grant?.grant.donor !== donor ||
      grant.grant.name !== name ||
      JSON.stringify(grant.coverage) !== JSON.stringify(coverage)
    )
      throw new Error(`Inconsistent grant details: ${report.grantCode}`);
    const scope = { grantCode: report.grantCode, month: report.month };
    await tx.grantMonthReport.upsert({
      where: { grantCode_month: scope },
      create: report,
      update: report,
    });
    await tx.milestone.deleteMany({ where: scope });
    const milestones = parseMilestones(report.milestoneSummaryRaw).map(
      (milestone) => ({
        ...scope,
        ...milestone,
      }),
    );
    await tx.milestone.createMany({ data: milestones });
  }
  for (const { asset, donor } of data.assets) {
    if (
      grants.get(asset.grantCode)?.grant.donor !== donor ||
      !reports.has(JSON.stringify([asset.grantCode, asset.month]))
    )
      throw new Error(`Unmatched grant or month: ${asset.recordId}`);
  }
  await upsertRows(
    tx,
    "MediaAsset",
    ["recordId"],
    data.assets.map((m) => m.asset),
  );

  const rowsRead =
    responses.length +
    data.finances.length +
    data.reports.length +
    data.assets.length;
  const run = await tx.importRun.create({
    data: { files: data.files, rowsRead, rowsUpserted: rowsRead },
  });
  const issues: Prisma.DataQualityIssueCreateManyInput[] = [];
  for (const r of responses) {
    const grades = [
      [6, r.s6, r.m6],
      [7, r.s7, r.m7],
      [8, r.s8, r.m8],
    ];
    const gradeMismatch = grades.some(
      ([g, s, m]) => s + m > 0 && !r.classesLabel.includes(String(g)),
    );
    const subjectMismatch = grades.some(
      ([, s, m]) =>
        (s > 0 && !r.subjectLabel.includes("Science")) ||
        (m > 0 && !r.subjectLabel.includes("Math")),
    );
    if (gradeMismatch || subjectMismatch)
      issues.push({
        runId: run.id,
        code: "DATA_LABEL_MISMATCH",
        severity: "info",
        detail: {
          school: r.schoolCode,
          month: r.month,
          gradeMismatch,
          subjectMismatch,
        },
      });
    const total = r.enr6 + r.enr7 + r.enr8;
    const attendance = grades.reduce((sum, [, s, m]) => sum + s + m, 0);
    if (
      total !== r.totalEnrollment ||
      attendance !== r.totalAttendance ||
      (total > 0 &&
        Math.abs(attendance / (2 * total) - r.csvAttendanceRate) > 0.0000500001)
    )
      issues.push({
        runId: run.id,
        code: "DERIVED_VALUE_MISMATCH",
        severity: "warning",
        detail: { school: r.schoolCode, month: r.month },
      });
  }
  const running = new Map<string, number>();
  for (const { line } of [...data.finances].sort((a, b) =>
    a.line.month.localeCompare(b.line.month),
  )) {
    const key = JSON.stringify([line.grantCode, line.budgetLine]);
    const sum = (running.get(key) ?? 0) + line.monthlyUsed;
    running.set(key, sum);
    const delta = line.cumulativeUsed - sum;
    if (delta)
      issues.push({
        runId: run.id,
        code: "FIN_RECON_DIFF",
        severity: Math.abs(delta) > 1 ? "warning" : "info",
        detail: {
          grant: line.grantCode,
          month: line.month,
          budgetLine: line.budgetLine,
          delta,
        },
      });
  }
  await tx.dataQualityIssue.createMany({ data: issues });
  return {
    importRun: run.id,
    sourceRows: rowsRead,
    qualityNotes: issues.length,
  };
}
