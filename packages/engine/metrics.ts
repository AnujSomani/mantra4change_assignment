import { bands } from "./config.ts";

export type Grade = 6 | 7 | 8;
export type Subject = "Science" | "Math";
export type Filters = {
  month: string;
  district?: string;
  block?: string;
  grade?: Grade;
  subject?: Subject;
};
export type SchoolRow = {
  name?: string;
  districtName: string;
  blockName: string;
  response: {
    schoolCode: string;
    month: string;
    conducted: boolean;
    evidenceSubmitted: boolean;
  } & Record<`enr${Grade}` | `s${Grade}` | `m${Grade}`, number>;
};
export type Band = (typeof bands)[number]["name"];

export function classify(rate: number | null): Band | null {
  return rate === null
    ? null
    : ([...bands].reverse().find(({ minimum }) => rate >= minimum / 100)
        ?.name ?? "Critical");
}

export function worstOf(values: readonly (Band | null)[]): Band | null {
  return bands.find(({ name }) => values.includes(name))?.name ?? null;
}

export function indicator(count: number, possible: number) {
  const rate = possible === 0 ? null : count / possible;
  return { count, possible, rate, band: classify(rate) };
}

export type Indicator = ReturnType<typeof indicator>;

export function gapToNextBand(value: Indicator) {
  if (value.band === null) return null;
  const next = bands[bands.findIndex(({ name }) => name === value.band) + 1];
  return next
    ? {
        band: next.name,
        additional:
          Math.ceil((next.minimum * value.possible) / 100) - value.count,
      }
    : null;
}

export function selectRows(rows: readonly SchoolRow[], filters: Filters) {
  return rows.filter(
    ({ districtName, blockName, response }) =>
      response.month === filters.month &&
      (filters.district === undefined || districtName === filters.district) &&
      (filters.block === undefined || blockName === filters.block),
  );
}

export function schoolMetrics(
  { response }: SchoolRow,
  { grade, subject }: Pick<Filters, "grade" | "subject">,
) {
  const grades: Grade[] = grade === undefined ? [6, 7, 8] : [grade];
  let enrollment = 0;
  let attendance = 0;
  for (const g of grades) {
    enrollment += response[`enr${g}`];
    if (subject !== "Math") attendance += response[`s${g}`];
    if (subject !== "Science") attendance += response[`m${g}`];
  }
  return {
    enrollment,
    attendance,
    possible: enrollment * (subject === undefined ? 2 : 1),
    participated:
      grade !== undefined || subject !== undefined
        ? attendance > 0
        : response.conducted,
  };
}

export function computeKpis(rows: readonly SchoolRow[], filters: Filters) {
  const scope = selectRows(rows, filters);
  let participating = 0;
  let evidence = 0;
  let participatingEvidence = 0;
  let enrollment = 0;
  let attendance = 0;
  let possible = 0;
  let participatingAttendance = 0;
  let participatingPossible = 0;
  for (const row of scope) {
    const school = schoolMetrics(row, filters);
    enrollment += school.enrollment;
    attendance += school.attendance;
    possible += school.possible;
    if (row.response.evidenceSubmitted) evidence++;
    if (school.participated) {
      participating++;
      participatingAttendance += school.attendance;
      participatingPossible += school.possible;
      if (row.response.evidenceSubmitted) participatingEvidence++;
    }
  }
  const evidenceAvailable =
    filters.grade === undefined && filters.subject === undefined;
  return {
    schools: scope.length,
    enrollment,
    participation: indicator(participating, scope.length),
    evidence: evidenceAvailable ? indicator(evidence, scope.length) : null,
    attendance: indicator(attendance, possible),
    participatingEvidence: evidenceAvailable
      ? indicator(participatingEvidence, participating)
      : null,
    participatingAttendance: indicator(
      participatingAttendance,
      participatingPossible,
    ),
  };
}

export type Kpis = ReturnType<typeof computeKpis>;

export function previousMonth(month: string) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 2, 1)).toISOString().slice(0, 7);
}

export function compareMonths(current: Kpis, previous: Kpis | null) {
  if (!current.schools || !previous?.schools) return null;
  function change(now: Indicator | null, before: Indicator | null) {
    if (!now || !before) return null;
    return {
      count: now.count - before.count,
      percentagePoints:
        now.rate === null || before.rate === null
          ? null
          : (now.rate - before.rate) * 100,
    };
  }
  return {
    schools: current.schools - previous.schools,
    enrollment: current.enrollment - previous.enrollment,
    participation: change(current.participation, previous.participation),
    evidence: change(current.evidence, previous.evidence),
    attendance: change(current.attendance, previous.attendance),
    participatingEvidence: change(
      current.participatingEvidence,
      previous.participatingEvidence,
    ),
    participatingAttendance: change(
      current.participatingAttendance,
      previous.participatingAttendance,
    ),
  };
}
