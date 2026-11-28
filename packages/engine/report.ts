import { buildFactLedger, kpiEntries, monthEnd, type Fact } from "./facts.ts";
import { explainGeo, prioritise, rollupByGeo } from "./geography.ts";
import {
  compareMonths,
  computeKpis,
  previousMonth,
  type Filters,
  type SchoolRow,
} from "./metrics.ts";

export function renderTemplate(template: string, ledger: readonly Fact[]) {
  const facts = new Map(ledger.map((fact) => [fact.id, fact]));
  return template.replace(/\{\{fact:([^{}]+)\}\}/g, (_, id: string) => {
    const fact = facts.get(id);
    if (!fact) throw new Error(`Unknown fact ${id}`);
    if (fact.value === null) return "N/A";
    if (fact.unit === "fraction" && typeof fact.value === "number") {
      return `${(100 * fact.value).toFixed(1)}%`;
    }
    if (fact.unit === "codes" && fact.id.endsWith(".spending_flags")) {
      const descriptions: Record<string, string> = {
        None: "no spending alert",
        FIN_UNDERSPEND: "spending below the expected pace",
        FIN_OVERSPEND: "spending above the approved budget",
      };
      return String(fact.value)
        .split(", ")
        .map((flag) => descriptions[flag] ?? flag)
        .join(", ");
    }
    return String(fact.value);
  });
}

export function renderGrantReport(grant: {
  prefix: string;
  ledger: readonly Fact[];
}) {
  const { prefix, ledger } = grant;
  const token = (key: string) => `{{fact:${prefix}.${key}}}`;
  const band = ledger.find(({ id }) => id === `${prefix}.risk`)?.value;
  const opening =
    band === "On Track"
      ? "All available indicators meet the On Track threshold."
      : band === null
        ? "No performance rates are available."
        : "The weakest school performance indicator determines the overall band.";
  const milestones = ledger.filter(({ id }) =>
    id.startsWith(`${prefix}.milestone.`),
  );
  const media = ledger.filter(({ id }) => id.startsWith(`${prefix}.media.`));
  const entries = (facts: readonly Fact[]) =>
    facts.map(({ id, label }) => `${label} — {{fact:${id}}}`).join("\n");
  const template = [
    `School outcomes\n${token("completed")} of ${token("schools")} schools participated (${token("completion_rate")}), and ${token("evidence")} submitted evidence (${token("evidence_rate")}). Schools reported ${token("attendance")} student-sessions across ${token("enrollment")} enrolled students. Attendance reached ${token("attendance_rate")} of possible sessions. Overall performance: ${token("risk")}. ${opening}`,
    `Use of funds\nCumulative spending reached ${token("cumulative")} of ${token("approved")} approved units. Utilization was ${token("utilization")} against an expected pace of ${token("expected_pace")}. Budget assessment: ${token("spending_flags")}.`,
    `Milestones and reporting\nReported status: ${token("status")}. The recorded due date is ${token("due_date")} (assessment at review: ${token("deadline")}).${milestones.length ? `\n${entries(milestones)}` : "\nNo milestones were supplied for this period."}`,
    `Supporting evidence\nThe index lists ${token("media_count")} assets for this grant and month.${media.length ? `\n${entries(media)}` : ""}`,
  ].join("\n\n");
  return {
    mode: "deterministic" as const,
    text: renderTemplate(template, ledger),
    factIds: [
      ...new Set(
        [...template.matchAll(/\{\{fact:([^{}]+)\}\}/g)].map(
          (match) => match[1],
        ),
      ),
    ],
  };
}

export function buildReviewSummary(
  rows: readonly SchoolRow[],
  filters: Filters,
  asOf = monthEnd(filters.month),
) {
  const kpis = computeKpis(rows, filters);
  const prev = computeKpis(rows, {
    ...filters,
    month: previousMonth(filters.month),
  });
  const change = compareMonths(kpis, prev);
  const risk = explainGeo(kpis);
  const districts = rollupByGeo(rows, "district", filters);
  const blocks = rollupByGeo(rows, "block", filters);
  const scope = [
    filters.district,
    filters.block,
    filters.grade,
    filters.subject,
  ]
    .map((value) => encodeURIComponent(JSON.stringify(value ?? null)))
    .join(".");
  const prefix = `review.${filters.month}.${scope}`;
  const source = "Primary PBL school response CSVs";
  const ledger = buildFactLedger({
    prefix,
    source,
    asOf,
    rowCount: kpis.schools,
    entries: [
      ...kpiEntries(kpis),
      [
        "risk",
        "Overall risk",
        risk.band,
        "band",
        "Weakest available indicator band",
      ],
    ],
  });
  if (change) {
    ledger.push(
      ...buildFactLedger({
        prefix,
        source,
        asOf,
        rowCount: kpis.schools + prev.schools,
        entries: [
          [
            "schools_change",
            "Monthly school count change",
            change.schools,
            "schools",
            "Current school count minus previous",
          ],
          [
            "enrollment_change",
            "Monthly enrollment change",
            change.enrollment,
            "students",
            "Current enrollment minus previous",
          ],
          ...(
            [
              "participation",
              "evidence",
              "attendance",
              "participatingEvidence",
              "participatingAttendance",
            ] as const
          ).flatMap(
            (key) =>
              [
                [
                  `${key}_count_change`,
                  `${key} count change`,
                  change[key]?.count ?? null,
                  key.toLowerCase().includes("attendance")
                    ? "student-sessions"
                    : "schools",
                  "Current count minus previous count",
                ],
                [
                  `${key}_rate_change`,
                  `${key} rate change`,
                  change[key]?.percentagePoints ?? null,
                  "percentage points",
                  "100 × (current fraction minus previous fraction)",
                ],
              ] as const,
          ),
        ],
      }),
    );
  }
  for (const [level, groups] of [
    ["district", districts],
    ["block", blocks],
  ] as const) {
    for (const group of groups) {
      ledger.push(
        ...buildFactLedger({
          prefix: `${prefix}.${level}.${encodeURIComponent(group.name)}`,
          source,
          asOf,
          rowCount: group.kpis.schools,
          entries: [
            ...kpiEntries(group.kpis),
            [
              "affected_enrollment",
              "Affected enrollment",
              group.affectedEnrollment,
              "students",
              "Sum enrollment once for each school with no participation or low attendance",
            ],
            [
              "priority",
              "Priority score",
              group.priority,
              "score",
              "Overall severity weight × affected enrollment",
            ],
            ...group.risk.drivers.map(
              ({ name, gap }) =>
                [
                  `${name}_gap`,
                  `${name} gap to next band`,
                  gap?.additional ?? null,
                  name === "attendance" ? "student-sessions" : "schools",
                  "Ceiling of next threshold × possible count, minus current count",
                ] as const,
            ),
          ],
        }),
      );
    }
  }
  const districtPriorities = prioritise(districts);
  const blockPriorities = prioritise(blocks);
  const level = filters.district || filters.block ? "block" : "district";
  const targets = filters.block
    ? blocks
    : level === "block"
      ? blockPriorities
      : districtPriorities;
  const due = new Date(asOf);
  due.setUTCDate(due.getUTCDate() + 7);
  const tasks = {
    participation: [
      "Contact schools that did not run the selected sessions",
      "District coordinator",
      "completion_rate",
    ],
    evidence: [
      "Follow up on missing school evidence",
      "M&E lead",
      "evidence_rate",
    ],
    attendance: [
      "Review attendance gaps with school leads",
      "Field mentor",
      "attendance_rate",
    ],
  } as const;
  const recommendations = targets
    .flatMap((group) =>
      group.risk.drivers
        .filter((driver) => driver.reason !== null)
        .sort(
          (a, b) =>
            Number(b.band === group.risk.band) -
            Number(a.band === group.risk.band),
        )
        .map((driver) => {
          const [title, ownerRole, metric] = tasks[driver.name];
          return {
            month: filters.month,
            scopeType: level,
            scopeKey: group.name,
            title,
            ownerRole,
            priority:
              driver.band === "Critical"
                ? "high"
                : driver.band === "At Risk"
                  ? "medium"
                  : "low",
            dueDate: due.toISOString().slice(0, 10),
            status: "open",
            linkedMetric: driver.name,
            linkedFactId: `${prefix}.${level}.${encodeURIComponent(group.name)}.${metric}`,
            createdBy: "Monthly review",
          };
        }),
    )
    .slice(0, 5);
  return {
    filters,
    asOf,
    kpis,
    risk,
    change,
    districts,
    blocks,
    prefix,
    recommendations,
    districtPriorities,
    blockPriorities,
    ledger,
  };
}
