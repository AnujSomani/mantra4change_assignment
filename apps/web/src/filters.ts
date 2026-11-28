import type { FilterOptions } from "./api.ts";

export const filterNames = [
  "month",
  "district",
  "block",
  "grade",
  "subject",
] as const;
export type FilterName = (typeof filterNames)[number];
type FilterValues = Record<FilterName, string>;

export function resolveFilters(
  params: URLSearchParams,
  options: FilterOptions,
): FilterValues {
  function selected(name: FilterName, choices: readonly string[]) {
    const value = params.get(name) ?? "";
    return choices.includes(value) ? value : "";
  }

  const district = selected("district", options.districts);
  return {
    month: selected("month", options.months) || options.months.at(-1) || "",
    district,
    block: district
      ? selected("block", options.blocksByDistrict[district] ?? [])
      : "",
    grade: selected("grade", options.grades.map(String)),
    subject: selected("subject", options.subjects),
  };
}

export function filterQuery(values: FilterValues) {
  return new URLSearchParams(
    filterNames
      .filter((name) => values[name])
      .map((name) => [name, values[name]]),
  );
}
