import type { Geography } from "../../../packages/engine/geography.ts";
import type {
  compareMonths,
  Filters,
  Kpis,
} from "../../../packages/engine/metrics.ts";

export type FilterOptions = {
  aiAvailable: boolean;
  grants: { code: string; name: string; donor: string; districts: string[] }[];
  months: string[];
  districts: string[];
  blocksByDistrict: Record<string, string[]>;
  grades: NonNullable<Filters["grade"]>[];
  subjects: NonNullable<Filters["subject"]>[];
  isSynthetic: boolean;
};

export type KpiResponse = {
  kpis: Kpis;
  change: ReturnType<typeof compareMonths>;
};

export const apiBase =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "") ?? "";

async function getJson<T>(route: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`${apiBase}${route}`, { signal });
  if (!response.ok) throw new Error("The API could not load this view.");
  return response.json() as Promise<T>;
}

export function getDataHealth(signal: AbortSignal) {
  return getJson<{
    audit: {
      latest: { rowsRead: number; rowsUpserted: number } | null;
      issueCounts: { code: string; severity: string; count: number }[];
    };
    month: string;
    blocks: number;
    lowSample: number;
    reports: { code: string; month: string; differences: string[] }[];
  }>("/api/data-health/summary", signal);
}
export const filterOptionsQuery = {
  queryKey: ["filter-options"] as const,
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    getJson<FilterOptions>("/api/meta/filters", signal),
};
export type SchoolOption = { code: string; name: string };
export function getSchoolOptions(signal: AbortSignal) {
  return getJson<SchoolOption[]>("/api/review/chat/schools", signal);
}

export function getKpis(query: string, signal: AbortSignal) {
  return getJson<KpiResponse>(`/api/review/kpis?${query}`, signal);
}

export function getGeographies(
  query: string,
  level: "district" | "block",
  includeLowSample: boolean,
  signal: AbortSignal,
) {
  return getJson<{ geographies: Geography[]; ranked: Geography[] }>(
    `/api/review/geo?${query}&level=${level}&includeLowSample=${includeLowSample}`,
    signal,
  );
}

export function getTrend(query: string, signal: AbortSignal) {
  return getJson<{ trend: { month: string; kpis: Kpis }[] }>(
    `/api/review/trend?${query}`,
    signal,
  );
}

type GrantResponse = {
  facts: ReturnType<
    typeof import("../../../packages/engine/grants.ts").buildGrantFacts
  >;
  reconciliation: ReturnType<
    typeof import("../../../packages/engine/grants.ts").reconcileGrant
  >;
};

export function getGrantFacts(
  code: string,
  month: string,
  signal: AbortSignal,
) {
  return getJson<GrantResponse>(
    `/api/grants/${encodeURIComponent(code)}/facts?month=${encodeURIComponent(month)}`,
    signal,
  );
}

export async function saveGrantReport(
  code: string,
  month: string,
  mode: "ai" | "deterministic",
) {
  const response = await fetch(
    `${apiBase}/api/grants/${encodeURIComponent(code)}/report`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ month, mode }),
    },
  );
  if (!response.ok) throw new Error("Could not save report.");
  return response.json() as Promise<{
    id: number;
    mode: "ai" | "deterministic";
    text: string;
    factIds: string[];
    ledger: GrantResponse["facts"]["ledger"];
    fallbackReason: string | null;
  }>;
}

export type MonthlyReview = ReturnType<
  typeof import("../../../packages/engine/report.ts").buildReviewSummary
>;
export type RecommendedAction = MonthlyReview["recommendations"][number];
export type SavedAction = RecommendedAction & { id: number };

export function getMonthlyReview(query: string, signal: AbortSignal) {
  return getJson<MonthlyReview>(`/api/review/summary?${query}`, signal);
}
export function getActions(month: string, signal: AbortSignal) {
  return getJson<{ actions: SavedAction[] }>(
    `/api/actions?month=${encodeURIComponent(month)}`,
    signal,
  );
}
export async function writeAction(
  action: RecommendedAction | Pick<SavedAction, "id" | "status">,
) {
  const patch = "id" in action;
  const response = await fetch(
    `${apiBase}/api/actions${patch ? `/${action.id}` : ""}`,
    {
      method: patch ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch ? { status: action.status } : action),
    },
  );
  if (!response.ok) throw new Error("Action could not be saved.");
  return response.json() as Promise<SavedAction>;
}
