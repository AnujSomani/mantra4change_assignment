import { monthLabel } from "../../../packages/shared/month.ts";
import { Sidebar } from "./sidebar-nav.tsx";
import { MonthlyReviewView } from "./monthly-review.tsx";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BarChart3,
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  GraduationCap,
  RotateCcw,
  School,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  filterOptionsQuery,
  getKpis,
  type FilterOptions,
  type KpiResponse,
} from "./api.ts";
import { filterQuery, resolveFilters, type FilterName } from "./filters.ts";

import { decimal, number, percent } from "./format.ts";
import { Performance } from "./performance.tsx";

function Delta({ value, points }: { value?: number | null; points?: boolean }) {
  if (value == null) return <span className="delta">No prior comparison</span>;
  const shown = points ? Number(value.toFixed(1)) : value;
  if (shown === 0) return <span className="delta">No change</span>;
  const Icon = shown > 0 ? ArrowUp : ArrowDown;
  return (
    <span className={`delta ${shown > 0 ? "positive" : "negative"}`}>
      <Icon size={13} aria-hidden="true" />
      {shown > 0 ? "+" : "−"}
      {(points ? decimal : number).format(Math.abs(shown))}
      {points && " pp"}
    </span>
  );
}

function Metrics({ data, narrowed }: { data: KpiResponse; narrowed: boolean }) {
  const { kpis, change } = data;
  const cards = [
    {
      label: "Headline attendance rate",
      value: percent(kpis.attendance.rate),
      detail: `${number.format(kpis.attendance.possible)} possible student-sessions`,
      delta: change?.attendance?.percentagePoints,
      points: true,
      icon: BarChart3,
      primary: true,
    },
    {
      label: "Reported attendance",
      value: number.format(kpis.attendance.count),
      detail: "Student-sessions reported",
      delta: change?.attendance?.count,
      icon: Activity,
    },
    {
      label: "Total enrollment",
      value: number.format(kpis.enrollment),
      detail: "Students in the selected scope",
      delta: change?.enrollment,
      icon: GraduationCap,
    },
    {
      label: "Total schools",
      value: number.format(kpis.schools),
      detail: "Schools in the selected scope",
      delta: change?.schools,
      icon: School,
    },
    {
      label: "Participating schools",
      value: number.format(kpis.participation.count),
      detail: narrowed
        ? "Schools with reported attendance"
        : "Schools that ran PBL",
      delta: change?.participation?.count,
      icon: Users,
    },
    {
      label: "Participation rate",
      value: percent(kpis.participation.rate),
      detail: "Share of all schools",
      delta: change?.participation?.percentagePoints,
      points: true,
      icon: Activity,
    },
    {
      label: "Evidence submission rate",
      value: percent(kpis.evidence?.rate),
      detail: kpis.evidence
        ? `${number.format(kpis.evidence.count)} schools submitted evidence`
        : "Available for all grades and subjects",
      delta: change?.evidence?.percentagePoints,
      points: true,
      icon: ClipboardCheck,
    },
  ];
  return (
    <>
      <div className="metrics-grid">
        {cards.map(
          ({ label, value, detail, delta, points, icon: Icon, primary }) => (
            <article
              key={label}
              className={primary ? "metric featured" : "metric"}
            >
              <div className="metric-top">
                <span className="metric-icon">
                  <Icon size={19} strokeWidth={1.65} aria-hidden="true" />
                </span>
                <Delta value={delta} points={points} />
              </div>
              <h3>{label}</h3>
              <strong className="metric-value">{value}</strong>
              <p>{detail}</p>
              {primary && kpis.attendance.rate != null && (
                <meter
                  min={0}
                  max={1}
                  value={Math.min(1, kpis.attendance.rate)}
                  aria-label="Share of possible attendance"
                />
              )}
            </article>
          ),
        )}
      </div>
      <section
        className="secondary-panel"
        aria-label="Among participating schools"
      >
        <div>
          <h2>Among participating schools</h2>
          <p>Rates use participating schools as the denominator.</p>
        </div>
        <dl>
          <div>
            <dt>Evidence submission</dt>
            <dd>{percent(kpis.participatingEvidence?.rate)}</dd>
          </div>
          <div>
            <dt>Attendance</dt>
            <dd>{percent(kpis.participatingAttendance.rate)}</dd>
          </div>
        </dl>
      </section>
    </>
  );
}

function ReportFilters({
  options,
  filters,
  onChange,
  onReset,
}: {
  options: FilterOptions;
  filters: ReturnType<typeof resolveFilters>;
  onChange: (name: FilterName, value: string) => void;
  onReset: () => void;
}) {
  const fields: {
    name: FilterName;
    label: string;
    values: readonly string[];
    placeholder?: string;
    format?: (value: string) => string;
    disabled?: boolean;
  }[] = [
    {
      name: "month",
      label: "Reporting month",
      values: options.months,
      format: monthLabel,
    },
    {
      name: "district",
      label: "District",
      values: options.districts,
      placeholder: "All districts",
    },
    {
      name: "block",
      label: "Block",
      values: options.blocksByDistrict[filters.district] ?? [],
      placeholder: filters.district ? "All blocks" : "Select a district first",
      disabled: !filters.district,
    },
    {
      name: "grade",
      label: "Grade",
      values: options.grades.map(String),
      placeholder: "All grades",
      format: (grade) => `Grade ${grade}`,
    },
    {
      name: "subject",
      label: "Subject",
      values: options.subjects,
      placeholder: "All subjects",
    },
  ];
  const active = fields.filter(
    ({ name }) => name !== "month" && filters[name],
  ).length;
  return (
    <>
      <div className="filter-fields">
        {fields.map(
          ({ name, label, values, placeholder, format, disabled }) => (
            <label key={name} className="filter-field">
              {label}
              <span className="select-wrap">
                <select
                  name={name}
                  value={filters[name]}
                  disabled={disabled}
                  onChange={(event) => onChange(name, event.target.value)}
                >
                  {placeholder && <option value="">{placeholder}</option>}
                  {values.map((value) => (
                    <option key={value} value={value}>
                      {format?.(value) ?? value}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} aria-hidden="true" />
              </span>
            </label>
          ),
        )}
      </div>
      {filters.district &&
        !options.grants.some((grant) =>
          grant.districts.includes(filters.district),
        ) && <p>Not under a grant</p>}
      <button
        type="button"
        className="reset"
        disabled={!active}
        onClick={onReset}
      >
        <RotateCcw size={15} aria-hidden="true" /> Reset filters
      </button>
    </>
  );
}

function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="message" role="alert">
      {message}{" "}
      <button type="button" onClick={retry}>
        Try again
      </button>
    </div>
  );
}

export function App({ monthly = false }: { monthly?: boolean }) {
  const mainId = useId();
  const filtersId = useId();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [params, setParams] = useSearchParams();
  const options = useQuery(filterOptionsQuery);
  const filters = options.data ? resolveFilters(params, options.data) : null;
  const query = filters ? filterQuery(filters).toString() : "";
  const kpis = useQuery({
    queryKey: ["kpis", query],
    queryFn: ({ signal }) => getKpis(query, signal),
    enabled: !monthly && Boolean(filters?.month),
  });

  useEffect(() => {
    if (query && params.toString() !== query)
      setParams(query, { replace: true });
  }, [params, query, setParams]);

  function update(name: FilterName, value: string) {
    if (!filters) return;
    const next = { ...filters, [name]: value };
    if (name === "district") next.block = "";
    setParams(filterQuery(next));
  }

  return (
    <div className="shell">
      <a className="skip-link" href={`#${mainId}`}>
        Skip to program review
      </a>
      <Sidebar query={query}>
        <button
          type="button"
          className="filter-toggle"
          onClick={() => setFiltersOpen(!filtersOpen)}
          aria-expanded={filtersOpen}
          aria-controls={filtersId}
        >
          <SlidersHorizontal size={17} aria-hidden="true" /> Report filters{" "}
          <ChevronDown size={15} aria-hidden="true" />
        </button>
        <section
          id={filtersId}
          className={filtersOpen ? "sidebar-filters open" : "sidebar-filters"}
          aria-label="Report filters"
        >
          <h2>
            <SlidersHorizontal size={16} aria-hidden="true" /> Report filters
          </h2>
          {options.isPending && <output>Loading filters…</output>}
          {options.isError && (
            <LoadError
              message="Could not load filters."
              retry={() => void options.refetch()}
            />
          )}
          {options.data && filters?.month && (
            <ReportFilters
              options={options.data}
              filters={filters}
              onChange={update}
              onReset={() => setParams({ month: filters.month })}
            />
          )}
        </section>
      </Sidebar>
      <div className="workspace">
        <main id={mainId} className="content">
          <div className="page-heading">
            <div>
              <h1>{monthly ? "Monthly review" : "Program review"}</h1>
              <p>
                {monthly
                  ? "Review changes, export findings, and track follow-up actions."
                  : "Monthly school participation, evidence submissions, and student attendance."}
              </p>
            </div>
            {filters?.month && (
              <span className="month-chip">
                <CalendarDays size={17} aria-hidden="true" />{" "}
                {monthLabel(filters.month)}
              </span>
            )}
          </div>
          {monthly ? (
            filters?.month ? (
              <MonthlyReviewView
                key={query}
                query={query}
                month={filters.month}
              />
            ) : (
              <p>Waiting for a reporting month.</p>
            )
          ) : (
            <>
              {" "}
              <section
                className="overview"
                aria-label="Key indicators"
                aria-busy={kpis.isFetching || options.isFetching}
              >
                <div className="overview-heading">
                  <h2>Key indicators</h2>
                  <p>
                    Compared with the previous month.{" "}
                    <abbr title="Percentage points">pp</abbr> = percentage
                    points.
                  </p>
                </div>
                {(options.isPending || (filters?.month && kpis.isPending)) && (
                  <output className="message">Loading indicators…</output>
                )}
                {options.data && !filters?.month && (
                  <p className="message">No reporting months are available.</p>
                )}
                {kpis.isError && (
                  <LoadError
                    message="Could not load indicators."
                    retry={() => void kpis.refetch()}
                  />
                )}
                {kpis.data &&
                  (kpis.data.kpis.schools === 0 ? (
                    <p className="message">
                      No school records match these filters.
                    </p>
                  ) : (
                    <Metrics
                      data={kpis.data}
                      narrowed={Boolean(filters?.grade || filters?.subject)}
                    />
                  ))}
              </section>
              {filters?.month && (
                <Performance
                  key={query}
                  query={query}
                  blocksByDistrict={options.data?.blocksByDistrict ?? {}}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
