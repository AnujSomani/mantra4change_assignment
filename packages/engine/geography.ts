import { bands, rules } from "./config.ts";
import {
  classify,
  computeKpis,
  gapToNextBand,
  schoolMetrics,
  selectRows,
  worstOf,
  type Band,
  type Filters,
  type Kpis,
  type SchoolRow,
} from "./metrics.ts";

export function explainGeo(kpis: Kpis, lowSample = false) {
  const { participation, evidence, attendance } = kpis;
  const indicators = [
    { name: "participation", value: participation, reason: "NOT_RUN" },
    { name: "evidence", value: evidence, reason: "EVIDENCE_GAP" },
    { name: "attendance", value: attendance, reason: "ATTENDANCE_LOW" },
  ] as const;
  const drivers = indicators.map(({ name, value, reason }) => ({
    name,
    band: value?.band ?? null,
    reason: value?.band && value.band !== "On Track" ? reason : null,
    gap: value ? gapToNextBand(value) : null,
  }));
  const reasons: string[] = drivers.flatMap(({ reason }) =>
    reason ? [reason] : [],
  );
  if (lowSample) reasons.push("LOW_SAMPLE");
  return { band: worstOf(drivers.map(({ band }) => band)), drivers, reasons };
}

export function rollupByGeo(
  rows: readonly SchoolRow[],
  level: "district" | "block",
  filters: Filters,
) {
  const groups = new Map<string, SchoolRow[]>();
  for (const row of selectRows(rows, filters)) {
    const key = level === "district" ? row.districtName : row.blockName;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  return [...groups.entries()]
    .map(([name, group]) => {
      const kpis = computeKpis(group, filters);
      const lowSample =
        level === "block" && kpis.schools < rules.minBlockSchools;
      const risk = explainGeo(kpis, lowSample);
      const affected = new Map<string, number>();
      for (const row of group) {
        const school = schoolMetrics(row, filters);
        const band = classify(
          school.possible ? school.attendance / school.possible : null,
        );
        if (!school.participated || (band !== null && band !== "On Track")) {
          affected.set(row.response.schoolCode, school.enrollment);
        }
      }
      const affectedEnrollment = [...affected.values()].reduce(
        (sum, enrollment) => sum + enrollment,
        0,
      );
      const weight = bands.find(({ name }) => name === risk.band)?.weight ?? 0;
      return {
        name,
        kpis,
        lowSample,
        risk,
        affectedEnrollment,
        priority: weight * affectedEnrollment,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type Geography = ReturnType<typeof rollupByGeo>[number];

export function prioritise(
  geographies: readonly Geography[],
  includeLowSample = false,
) {
  return geographies
    .filter(({ lowSample }) => includeLowSample || !lowSample)
    .sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));
}

export function schoolTrajectory(rows: readonly SchoolRow[], endMonth: string) {
  const ordered = rows
    .filter(({ response }) => response.month <= endMonth)
    .sort((a, b) => a.response.month.localeCompare(b.response.month));
  const latest = ordered.at(-1);
  if (!latest || latest.response.month !== endMonth || ordered.length < 2)
    return null;
  const earlier = ordered.slice(0, -1);
  if (!ordered.some(({ response }) => response.conducted)) return "Stuck";
  if (!latest.response.conducted) return "Slipping";
  if (earlier.some(({ response }) => !response.conducted)) return "Recovered";

  function severity(row: SchoolRow) {
    const school = schoolMetrics(row, {});
    const band: Band | null = classify(
      school.possible ? school.attendance / school.possible : null,
    );
    return bands.findIndex(({ name }) => name === band);
  }

  const firstBand = severity(ordered[0]);
  const lastBand = severity(latest);
  if (firstBand < 0 || lastBand < 0) return null;
  if (lastBand < firstBand) return "Slipping";
  if (lastBand > firstBand) return "Improving";
  return "Steady";
}
