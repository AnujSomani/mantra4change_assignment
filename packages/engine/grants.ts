import { parseMilestones } from "../shared/milestones.ts";
import { rules } from "./config.ts";
import { buildFactLedger, kpiEntries, monthEnd, type Fact } from "./facts.ts";
import { explainGeo } from "./geography.ts";
import { computeKpis, type Band, type SchoolRow } from "./metrics.ts";

type ProvidedStats = {
  sampledSchools: number;
  completed: number;
  completionRate: number;
  withEvidence: number;
  evidenceRate: number;
  enrollment: number;
  attendance: number;
  attendanceRate: number;
  riskStatus: Band;
};

export type GrantData = {
  schools: readonly SchoolRow[];
  finances: readonly {
    grant: { code: string; periodStart: Date; periodEnd: Date };
    coverage: readonly string[];
    line: {
      grantCode: string;
      month: string;
      budgetLine: string;
      approvedUnits: number;
      monthlyUsed: number;
      cumulativeUsed: number;
      csvCumulativeRate: number;
    };
  }[];
  reports: readonly {
    report: {
      grantCode: string;
      month: string;
      dueDate: Date;
      reportStatus: string;
      milestoneSummaryRaw: string;
      providedDraftText?: string;
      providedStats: ProvidedStats;
    };
  }[];
  assets: readonly {
    asset: {
      recordId: string;
      grantCode: string;
      month: string;
      title: string;
      caption: string;
      relativePath: string;
      usageNote: string;
      isSynthetic: boolean;
    };
  }[];
};

const sources = {
  schools: "Primary PBL school response CSVs",
  finance: "01_Grant_Profile_and_Finance.csv",
  report: "02_Grant_Performance_and_Report_Material.csv",
  media: "03_Evidence_and_Media_Index.csv",
};

function grantPerformance(data: GrantData, grantCode: string, month: string) {
  const profile = data.finances.find(
    ({ grant, line }) => grant.code === grantCode && line.month === month,
  );
  if (!profile) throw new Error(`Unknown grant-month ${grantCode} ${month}`);
  const schools = data.schools.filter(({ districtName }) =>
    profile.coverage.includes(districtName),
  );
  const kpis = computeKpis(schools, { month });
  return { profile, kpis, risk: explainGeo(kpis) };
}

export function reconcileGrant(
  data: GrantData,
  grantCode: string,
  month: string,
) {
  const { kpis, risk } = grantPerformance(data, grantCode, month);
  const provided = data.reports.find(
    ({ report }) => report.grantCode === grantCode && report.month === month,
  )?.report.providedStats;
  const fraction = (rate: number | null) =>
    rate === null ? null : Number(rate.toFixed(4));
  const computed = {
    sampledSchools: kpis.schools,
    completed: kpis.participation.count,
    completionRate: fraction(kpis.participation.rate),
    withEvidence: kpis.evidence?.count ?? null,
    evidenceRate: fraction(kpis.evidence?.rate ?? null),
    enrollment: kpis.enrollment,
    attendance: kpis.attendance.count,
    attendanceRate: fraction(kpis.attendance.rate),
    riskStatus: risk.band,
  };
  const differences = (Object.keys(computed) as (keyof ProvidedStats)[]).filter(
    (key) => computed[key] !== provided?.[key],
  );
  return {
    computed,
    provided: provided ?? null,
    differences,
    matches: differences.length === 0,
  };
}

function monthIndex(month: string) {
  const [year, number] = month.split("-").map(Number);
  return year * 12 + number;
}

function grantFinance(
  data: GrantData,
  grantCode: string,
  month: string,
  periodStart: Date,
  periodEnd: Date,
) {
  const history = data.finances.filter(
    ({ line }) => line.grantCode === grantCode && line.month <= month,
  );
  const current = history.filter(({ line }) => line.month === month);
  const approved = current.reduce(
    (sum, { line }) => sum + line.approvedUnits,
    0,
  );
  const monthly = current.reduce((sum, { line }) => sum + line.monthlyUsed, 0);
  const cumulative = current.reduce(
    (sum, { line }) => sum + line.cumulativeUsed,
    0,
  );
  const utilization = approved === 0 ? null : cumulative / approved;
  const start = monthIndex(periodStart.toISOString().slice(0, 7));
  const end = monthIndex(periodEnd.toISOString().slice(0, 7));
  const expectedPace = Math.max(
    0,
    Math.min(1, (monthIndex(month) - start + 1) / (end - start + 1)),
  );
  const differences = current.flatMap(({ line }) => {
    const running = history
      .filter((entry) => entry.line.budgetLine === line.budgetLine)
      .reduce((sum, entry) => sum + entry.line.monthlyUsed, 0);
    const unitDifference = line.cumulativeUsed - running;
    const rateDifference =
      line.approvedUnits === 0
        ? null
        : line.cumulativeUsed / line.approvedUnits - line.csvCumulativeRate;
    return Math.abs(unitDifference) > rules.financeUnitTolerance ||
      (rateDifference !== null &&
        Math.abs(rateDifference) > rules.financeRateTolerance + Number.EPSILON)
      ? [{ budgetLine: line.budgetLine, unitDifference, rateDifference }]
      : [];
  });
  const reasons: string[] = [];
  if (
    utilization !== null &&
    utilization < expectedPace - rules.underspendTolerance
  )
    reasons.push("FIN_UNDERSPEND");
  if (utilization !== null && utilization > 1) reasons.push("FIN_OVERSPEND");
  if (differences.length) reasons.push("FIN_RECON_DIFF");
  return {
    approved,
    monthly,
    cumulative,
    utilization,
    expectedPace,
    differences,
    reasons,
    rowCount: current.length,
    historyRowCount: history.length,
  };
}

export function buildGrantFacts(
  data: GrantData,
  grantCode: string,
  month: string,
  asOf = monthEnd(month),
) {
  const { profile, kpis, risk } = grantPerformance(data, grantCode, month);
  const sourceReport = data.reports.find(
    ({ report }) => report.grantCode === grantCode && report.month === month,
  )?.report;
  const finance = grantFinance(
    data,
    grantCode,
    month,
    profile.grant.periodStart,
    profile.grant.periodEnd,
  );
  const milestones = sourceReport
    ? parseMilestones(sourceReport.milestoneSummaryRaw)
    : [];
  const assets = data.assets
    .filter(
      ({ asset }) => asset.grantCode === grantCode && asset.month === month,
    )
    .map(({ asset }) => asset)
    .sort((a, b) => a.recordId.localeCompare(b.recordId));
  const dueDate = sourceReport?.dueDate.toISOString().slice(0, 10) ?? null;
  const daysUntilDue = dueDate
    ? (Date.parse(dueDate) - Date.parse(asOf)) / 86_400_000
    : null;
  const deadline =
    daysUntilDue === null
      ? null
      : daysUntilDue < 0
        ? "Past due date"
        : daysUntilDue === 0
          ? "Due on review date"
          : "Before due date";
  const reportStatus = sourceReport?.reportStatus ?? null;
  const reasons = [
    ...risk.reasons,
    ...finance.reasons,
    ...(assets.length ? [] : ["MEDIA_MISSING"]),
  ];
  const prefix = `grant.${grantCode.replace(/^GRANT_(.+)_\d{4}$/, "$1")}.${month}`;

  function facts(
    source: string,
    rowCount: number,
    entries: Parameters<typeof buildFactLedger>[0]["entries"],
  ) {
    return buildFactLedger({ prefix, source, rowCount, asOf, entries });
  }

  const ledger: Fact[] = [
    ...facts(sources.schools, kpis.schools, [
      ...kpiEntries(kpis),
      [
        "risk",
        "Overall risk",
        risk.band,
        "band",
        "Weakest available participation, evidence and attendance band",
      ],
    ]),
    ...facts(sources.finance, finance.rowCount, [
      [
        "approved",
        "Approved budget",
        finance.approved,
        "synthetic units",
        "Sum approved units in selected month",
      ],
      [
        "monthly_used",
        "Monthly use",
        finance.monthly,
        "synthetic units",
        "Sum monthly use in selected month",
      ],
      [
        "cumulative",
        "Cumulative use",
        finance.cumulative,
        "synthetic units",
        "Sum reported cumulative use in selected month",
      ],
      [
        "utilization",
        "Utilization",
        finance.utilization,
        "fraction",
        "Cumulative use / approved units",
      ],
      [
        "expected_pace",
        "Expected spending pace",
        finance.expectedPace,
        "fraction",
        "Months elapsed through reporting month / grant duration in months",
      ],
      [
        "spending_flags",
        "Spending flags",
        finance.reasons
          .filter((reason) => reason !== "FIN_RECON_DIFF")
          .join(", ") || "None",
        "codes",
        "Flag utilization above budget or beyond the underspend tolerance",
      ],
    ]),
    ...facts(sources.finance, finance.historyRowCount, [
      [
        "finance_reconciliation",
        "Finance differences beyond tolerance",
        finance.differences.length,
        "budget lines",
        "Compare cumulative units to running monthly use and source rates to recomputed rates",
      ],
    ]),
    ...facts(sources.report, sourceReport ? 1 : 0, [
      [
        "status",
        "Reported status",
        reportStatus,
        "status",
        "Selected source report status",
      ],
      [
        "due_date",
        "Due date",
        dueDate,
        "date",
        "Selected source report due date",
      ],
      [
        "days_until_due",
        "Days until due date",
        daysUntilDue,
        "days",
        "Due date minus review date",
      ],
      [
        "deadline",
        "Deadline comparison",
        deadline,
        "status",
        "Compare due date with review date",
      ],
      ...milestones.map(
        ({ name, status, ownerRole }, i) =>
          [
            `milestone.${i + 1}`,
            name,
            `${status} (${ownerRole})`,
            "status",
            "Parsed selected report milestone",
          ] as const,
      ),
    ]),
    ...facts(sources.media, assets.length, [
      [
        "media_count",
        "Evidence assets",
        assets.length,
        "assets",
        "Count selected grant-month media records",
      ],
    ]),
    ...assets.flatMap((asset) =>
      facts(sources.media, 1, [
        [
          `media.${asset.recordId}`,
          asset.title,
          asset.caption,
          "caption",
          "Selected indexed asset caption",
        ],
      ]),
    ),
  ];
  return {
    grantCode,
    month,
    asOf,
    prefix,
    coverage: [...profile.coverage],
    budgetLines: data.finances
      .filter(
        ({ line }) => line.grantCode === grantCode && line.month === month,
      )
      .map(({ line }) => ({
        name: line.budgetLine,
        approved: line.approvedUnits,
        monthly: line.monthlyUsed,
        cumulative: line.cumulativeUsed,
        utilization: line.approvedUnits
          ? line.cumulativeUsed / line.approvedUnits
          : null,
      })),
    draftAudit: {
      sourceText: sourceReport?.providedDraftText ?? null,
      conflict:
        /core indicators are on track/i.test(
          sourceReport?.providedDraftText ?? "",
        ) &&
        risk.band !== null &&
        risk.band !== "On Track",
    },
    kpis,
    risk,
    finance,
    reportStatus,
    deadline,
    daysUntilDue,
    milestones,
    assets,
    reasons,
    ledger,
  };
}
