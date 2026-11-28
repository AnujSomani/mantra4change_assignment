import type { Kpis } from "./metrics.ts";

export type Fact = {
  id: string;
  label: string;
  value: string | number | boolean | null;
  unit: string;
  formula: string;
  source: string;
  rowCount: number;
  asOf: string;
};

export function buildFactLedger(scope: {
  prefix: string;
  source: string;
  rowCount: number;
  asOf: string;
  entries: readonly (readonly [
    key: string,
    label: string,
    value: Fact["value"],
    unit: string,
    formula: string,
  ])[];
}): Fact[] {
  return scope.entries.map(([key, label, value, unit, formula]) => ({
    id: `${scope.prefix}.${key}`,
    label,
    value,
    unit,
    formula,
    source: scope.source,
    rowCount: scope.rowCount,
    asOf: scope.asOf,
  }));
}

export function kpiEntries(
  kpis: Kpis,
): Parameters<typeof buildFactLedger>[0]["entries"] {
  return [
    [
      "schools",
      "Schools in scope",
      kpis.schools,
      "schools",
      "Count selected school rows",
    ],
    [
      "completed",
      "Participating schools",
      kpis.participation.count,
      "schools",
      "Count schools participating in scope",
    ],
    [
      "completion_rate",
      "Participation rate",
      kpis.participation.rate,
      "fraction",
      "Participating schools / schools in scope",
    ],
    [
      "evidence",
      "Schools with evidence",
      kpis.evidence?.count ?? null,
      "schools",
      "Count schools submitting evidence",
    ],
    [
      "evidence_rate",
      "Evidence rate",
      kpis.evidence?.rate ?? null,
      "fraction",
      "Schools with evidence / schools in scope",
    ],
    [
      "enrollment",
      "Enrollment",
      kpis.enrollment,
      "students",
      "Sum selected grade enrollment",
    ],
    [
      "attendance",
      "Reported attendance",
      kpis.attendance.count,
      "student-sessions",
      "Sum selected numeric attendance columns",
    ],
    [
      "attendance_rate",
      "Headline attendance rate",
      kpis.attendance.rate,
      "fraction",
      "Reported attendance / possible attendance in scope",
    ],
    [
      "participating_evidence_rate",
      "Evidence among participating schools",
      kpis.participatingEvidence?.rate ?? null,
      "fraction",
      "Participating schools with evidence / participating schools",
    ],
    [
      "participating_attendance_rate",
      "Attendance among participating schools",
      kpis.participatingAttendance.rate,
      "fraction",
      "Participating attendance / participating possible attendance",
    ],
  ];
}

export function monthEnd(month: string) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
}
