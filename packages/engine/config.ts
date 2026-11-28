export const bands = [
  { name: "Critical", minimum: 0, weight: 4 },
  { name: "At Risk", minimum: 35, weight: 3 },
  { name: "Behind", minimum: 60, weight: 2 },
  { name: "On Track", minimum: 75, weight: 0 },
] as const;

export const rules = {
  minBlockSchools: 5,
  financeRateTolerance: 0.015,
  financeUnitTolerance: 1,
  underspendTolerance: 0.15,
};
