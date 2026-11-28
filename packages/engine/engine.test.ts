import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import {
  readPackage,
  type Dataset,
} from "../../apps/api/scripts/import/read.ts";
import {
  buildGrantFacts,
  buildReviewSummary,
  classify,
  compareMonths,
  computeKpis,
  explainGeo,
  gapToNextBand,
  indicator,
  prioritise,
  reconcileGrant,
  renderGrantReport,
  renderTemplate,
  rollupByGeo,
  schoolTrajectory,
  type SchoolRow,
} from "./index.ts";

let data: Dataset;
beforeAll(() => {
  data = readPackage(fileURLToPath(new URL("../../data/", import.meta.url)));
});

function school(
  code: string,
  options: {
    month?: string;
    runs?: boolean;
    science?: number;
    enrollment?: number;
    block?: string;
  } = {},
): SchoolRow {
  const {
    month = "2025-09",
    runs = true,
    science = 8,
    enrollment = 10,
    block = "A",
  } = options;
  return {
    districtName: "District A",
    blockName: block,
    response: {
      schoolCode: code,
      month,
      conducted: runs,
      evidenceSubmitted: runs,
      enr6: enrollment,
      s6: runs ? science : 0,
      m6: 0,
      enr7: 0,
      s7: 0,
      m7: 0,
      enr8: 0,
      s8: 0,
      m8: 0,
    },
  };
}

describe("School performance", () => {
  it.each([
    ["2025-07", 1687, 1074, 402142, 349528],
    ["2025-08", 1899, 1395, 402142, 418667],
    ["2025-09", 2119, 1734, 402142, 487336],
  ])(
    "recomputes totals for %s",
    (month, participated, evidence, enrollment, attendance) => {
      const kpis = computeKpis(data.schools, { month });
      expect(kpis.schools).toBe(2300);
      expect(kpis.participation.count).toBe(participated);
      expect(kpis.evidence?.count).toBe(evidence);
      expect(kpis.enrollment).toBe(enrollment);
      expect(kpis.attendance.count).toBe(attendance);
      expect(kpis.attendance.possible).toBe(enrollment * 2);
    },
  );

  it("uses different attendance denominators for September headline and secondary rates", () => {
    const kpis = computeKpis(data.schools, { month: "2025-09" });
    expect(((kpis.attendance.rate ?? 0) * 100).toFixed(1)).toBe("60.6");
    expect(((kpis.participatingAttendance.rate ?? 0) * 100).toFixed(1)).toBe(
      "65.1",
    );
    expect(kpis.participatingEvidence?.possible).toBe(2119);
  });

  it("uses numeric fields when combining grade and subject filters", () => {
    const result = computeKpis(data.schools, {
      month: "2025-09",
      grade: 7,
      subject: "Math",
    });
    const rows = data.schools
      .filter(({ response }) => response.month === "2025-09")
      .map(({ response }) => response);
    expect(result.participation.count).toBe(
      rows.filter(({ m7 }) => m7 > 0).length,
    );
    expect(result.attendance.count).toBe(
      rows.reduce((sum, { m7 }) => sum + m7, 0),
    );
    expect(result.attendance.possible).toBe(
      rows.reduce((sum, { enr7 }) => sum + enr7, 0),
    );
    expect(result.evidence).toBeNull();
    expect(result.participatingEvidence).toBeNull();
  });

  it("distinguishes empty, zero-possible and zero-attendance scopes", () => {
    const filter = { month: "2025-09" };
    const empty = computeKpis([], filter);
    expect(empty.participation.rate).toBeNull();
    expect(explainGeo(empty).band).toBeNull();
    const zeroPossible = computeKpis(
      [school("A", { science: 0, enrollment: 0 })],
      filter,
    );
    expect(zeroPossible.attendance.rate).toBeNull();
    expect(zeroPossible.participation.rate).toBe(1);
    expect(
      computeKpis([school("A", { runs: false })], filter).attendance.rate,
    ).toBe(0);
  });

  it("reports count changes and percentage points and leaves July's change unavailable", () => {
    const sep = buildReviewSummary(data.schools, { month: "2025-09" });
    expect(sep.change?.participation?.count).toBe(220);
    expect(sep.change?.participation?.percentagePoints).toBeCloseTo(
      (220 / 2300) * 100,
    );
    expect(sep.change?.attendance?.count).toBe(68669);
    expect(sep.change?.evidence?.count).toBe(339);
    expect(sep.change?.enrollment).toBe(0);
    expect(
      buildReviewSummary(data.schools, { month: "2025-07" }).change,
    ).toBeNull();
    expect(compareMonths(sep.kpis, null)).toBeNull();
    expect(
      sep.ledger.find(({ id }) => id.endsWith(".attendance_count_change"))
        ?.value,
    ).toBe(68669);
  });

  it.each([
    [0, "Critical"],
    [0.35, "At Risk"],
    [0.6, "Behind"],
    [0.75, "On Track"],
    [0.7496, "Behind"],
  ])("classifies raw rate %d", (rate, band) => {
    expect(classify(rate)).toBe(band);
  });

  it("rounds the target count upward when computing gaps", () => {
    expect((0.7496 * 100).toFixed(1)).toBe("75.0");
    expect(gapToNextBand(indicator(7496, 10000))).toEqual({
      band: "On Track",
      additional: 4,
    });
    expect(gapToNextBand(indicator(1, 7))).toEqual({
      band: "At Risk",
      additional: 2,
    });
    expect(gapToNextBand(indicator(3, 5))).toEqual({
      band: "On Track",
      additional: 1,
    });
    expect(gapToNextBand(indicator(0, 0))).toBeNull();
    expect(gapToNextBand(indicator(3, 4))).toBeNull();
  });

  it("keeps all blocks visible and ranks eligible blocks by affected enrollment times severity", () => {
    const rows = [
      school("small", { runs: false, enrollment: 1000, block: "Tiny" }),
      ...Array.from({ length: 5 }, (_, i) =>
        school(`A${i}`, { runs: false, enrollment: 10 }),
      ),
      ...Array.from({ length: 5 }, (_, i) =>
        school(`B${i}`, { science: 90, enrollment: 100, block: "B" }),
      ),
    ];
    const blocks = rollupByGeo(rows, "block", { month: "2025-09" });
    expect(blocks.find(({ name }) => name === "Tiny")?.risk.reasons).toContain(
      "LOW_SAMPLE",
    );
    expect(blocks.find(({ name }) => name === "A")?.affectedEnrollment).toBe(
      50,
    );
    expect(prioritise(blocks).map(({ name }) => name)).toEqual(["B", "A"]);
    expect(prioritise(blocks, true)[0].name).toBe("Tiny");
    expect(
      rollupByGeo(rows, "district", { month: "2025-09", block: "B" })[0].kpis
        .schools,
    ).toBe(5);
  });

  it("applies trajectory precedence before comparing the endpoint bands", () => {
    const row = (month: string, runs: boolean, science: number) =>
      school("A", { month, runs, science, enrollment: 20 });
    const july = row("2025-07", true, 38);
    const august = row("2025-08", false, 0);
    const sep = row("2025-09", true, 16);
    expect(schoolTrajectory([sep, july, august], "2025-09")).toBe("Recovered");
    expect(schoolTrajectory([july, sep], "2025-09")).toBe("Slipping");
    expect(schoolTrajectory([row("2025-07", true, 5), sep], "2025-09")).toBe(
      "Improving",
    );
    expect(schoolTrajectory([july, row("2025-09", false, 0)], "2025-09")).toBe(
      "Slipping",
    );
    expect(
      schoolTrajectory([august, row("2025-09", false, 0)], "2025-09"),
    ).toBe("Stuck");
    expect(schoolTrajectory([row("2025-07", true, 17), sep], "2025-09")).toBe(
      "Steady",
    );
    expect(schoolTrajectory([july], "2025-09")).toBeNull();
  });
});

describe("Grant review", () => {
  const grant = "GRANT_AA_2025";
  it("reconciles all nine source reports at exact count and CSV fraction precision", () => {
    expect(data.reports).toHaveLength(9);
    for (const { report } of data.reports) {
      expect(
        reconcileGrant(data, report.grantCode, report.month).differences,
        `${report.grantCode} ${report.month}`,
      ).toEqual([]);
    }
  });

  it("derives September AA facts from covered primary rows", () => {
    const { kpis, risk } = buildGrantFacts(data, grant, "2025-09");
    expect(kpis.schools).toBe(661);
    expect(kpis.participation.count).toBe(618);
    expect(kpis.evidence?.count).toBe(521);
    expect(kpis.enrollment).toBe(115517);
    expect(kpis.attendance.count).toBe(137517);
    expect(kpis.attendance.rate).toBeCloseTo(0.5952, 4);
    expect(risk.band).toBe("At Risk");
  });

  it.each(["AA", "BB", "CC"])(
    "flags closing underspend for %s and selects no July media",
    (code) => {
      const id = `GRANT_${code}_2025`;
      const sep = buildGrantFacts(data, id, "2025-09");
      expect(sep.finance.expectedPace).toBe(1);
      expect(sep.finance.reasons).toEqual(["FIN_UNDERSPEND"]);
      expect(sep.finance.utilization).toBe(
        sep.finance.cumulative / sep.finance.approved,
      );
      const july = buildGrantFacts(data, id, "2025-07");
      expect(july.assets).toEqual([]);
      expect(july.reasons).toContain("MEDIA_MISSING");
      expect(july.milestones).toHaveLength(2);
    },
  );

  it("uses explicit calendar dates without inferring a submission date", () => {
    const sep = buildGrantFacts(data, grant, "2025-09");
    const due = data.reports.find(
      ({ report }) => report.grantCode === grant && report.month === sep.month,
    )?.report;
    expect(sep.asOf).toBe("2025-09-30");
    expect(sep.reportStatus).toBe(due?.reportStatus);
    expect(sep.deadline).toBe("Before due date");
    expect(buildGrantFacts(data, grant, "2025-09", "2025-12-01").deadline).toBe(
      "Past due date",
    );
    expect(
      buildGrantFacts(
        data,
        grant,
        "2025-09",
        String(due?.dueDate.toISOString().slice(0, 10)),
      ).daysUntilDue,
    ).toBe(0);
  });

  it("renders repeatable text with resolvable facts and no source draft wording", () => {
    const sep = buildGrantFacts(data, "GRANT_BB_2025", "2025-09");
    const first = renderGrantReport(sep);
    expect(first).toEqual(
      renderGrantReport(buildGrantFacts(data, "GRANT_BB_2025", "2025-09")),
    );
    expect(first.mode).toBe("deterministic");
    expect(first.text).toContain("Overall performance: Behind.");
    expect(first.text).not.toContain("Core indicators are on track");
    expect(sep.ledger.map(({ id }) => id)).toEqual([
      ...new Set(sep.ledger.map(({ id }) => id)),
    ]);
    expect(first.factIds).toContain("grant.BB.2025-09.attendance_rate");
    for (const id of first.factIds) {
      expect(sep.ledger.find((entry) => entry.id === id)).toMatchObject({
        asOf: "2025-09-30",
        formula: expect.any(String),
        source: expect.any(String),
        rowCount: expect.any(Number),
      });
    }
    expect(() => renderTemplate("{{fact:missing}}", sep.ledger)).toThrow(
      "Unknown fact",
    );
  });
});

it("audits the supplied September drafts and scopes finance lines to the selected grant-month", () => {
  for (const code of ["AA", "BB", "CC"]) {
    const facts = buildGrantFacts(data, `GRANT_${code}_2025`, "2025-09");
    expect(facts.draftAudit.conflict).toBe(code !== "AA");
    expect(facts.budgetLines).toHaveLength(5);
    expect(
      facts.budgetLines.reduce((sum, line) => sum + line.cumulative, 0),
    ).toBe(facts.finance.cumulative);
  }
});

it("recommends scoped actions with resolvable evidence and review-relative deadlines", () => {
  const summary = buildReviewSummary(
    data.schools,
    { month: "2025-09", district: "District E", grade: 6 },
    "2025-10-01",
  );
  expect(summary.recommendations).toHaveLength(5);
  for (const action of summary.recommendations) {
    expect(action.scopeType).toBe("block");
    expect(action.linkedMetric).not.toBe("evidence");
    expect(action.dueDate).toBe("2025-10-08");
    expect(summary.ledger.some((fact) => fact.id === action.linkedFactId)).toBe(
      true,
    );
  }
});
