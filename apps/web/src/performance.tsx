import { monthLabel } from "../../../packages/shared/month.ts";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { bands, rules } from "../../../packages/engine/config.ts";
import type { Geography } from "../../../packages/engine/geography.ts";
import { getGeographies, getTrend } from "./api.ts";
import { number, percent } from "./format.ts";

const indicators = {
  participation: "Participation",
  evidence: "Evidence submission",
  attendance: "Attendance",
} as const;
const reasons = {
  NOT_RUN: "Participation is below the highest band.",
  EVIDENCE_GAP: "Evidence submission is below the highest band.",
  ATTENDANCE_LOW: "Attendance is below the highest band.",
};
const columns = [
  "Schools",
  "Participation",
  "Evidence",
  "Attendance",
  "Risk",
  "Affected students",
  "Priority",
] as const;
type Column = "Location" | (typeof columns)[number];

function bandOrder(band: Geography["risk"]["band"]) {
  return bands.findIndex(({ name }) => name === band);
}

function cell(row: Geography, column: (typeof columns)[number]) {
  switch (column) {
    case "Schools":
      return row.kpis.schools;
    case "Participation":
      return row.kpis.participation.rate;
    case "Evidence":
      return row.kpis.evidence?.rate ?? null;
    case "Attendance":
      return row.kpis.attendance.rate;
    case "Risk":
      return row.risk.band === null ? null : bandOrder(row.risk.band);
    case "Affected students":
      return row.affectedEnrollment;
    case "Priority":
      return row.priority;
  }
}

function Risk({ band }: { band: Geography["risk"]["band"] }) {
  return (
    <span className={`risk-band band-${bandOrder(band)}`}>{band ?? "N/A"}</span>
  );
}

function Explanation({
  row,
  close,
  reviewUrl,
}: {
  row: Geography;
  close: () => void;
  reviewUrl: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="explain-drawer"
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="performance-heading">
        <h2 id={title}>{row.name}</h2>
        <button type="button" onClick={close}>
          Close
        </button>
      </div>
      <p>
        <Risk band={row.risk.band} /> The overall band uses the weakest
        available indicator.
      </p>
      {row.lowSample && (
        <p className="sample-note">Low sample · {row.kpis.schools} schools.</p>
      )}
      <ul className="drivers">
        {row.risk.drivers.map(({ name, band, reason, gap }) => {
          const metric = row.kpis[name];
          return (
            <li key={name}>
              <h3>
                {indicators[name]} <Risk band={band} />
              </h3>
              {metric && metric.rate !== null ? (
                <p>
                  <strong title={String(metric.rate)}>
                    {percent(metric.rate)}
                  </strong>{" "}
                  · {number.format(metric.count)} of{" "}
                  {number.format(metric.possible)}{" "}
                  {name === "attendance" ? "student-sessions" : "schools"}
                </p>
              ) : (
                <p>
                  {name === "evidence" && !metric
                    ? "Unavailable with a grade or subject filter."
                    : "No rate available."}
                </p>
              )}
              {reason && <p>{reasons[reason]}</p>}
              {gap && (
                <p>
                  <strong>{number.format(gap.additional)}</strong> more{" "}
                  {name === "attendance" ? "student-sessions" : "schools"} to
                  reach {gap.band}.
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <p>
        Priority <strong>{number.format(row.priority)}</strong> ·{" "}
        {number.format(row.affectedEnrollment)} affected students weighted by
        risk severity.
      </p>
      <Link className="follow-link" to={reviewUrl}>
        Review follow-up actions <span aria-hidden="true">→</span>
      </Link>
    </dialog>
  );
}

function Rankings({
  title,
  rows,
  priority,
  inspect,
}: {
  title: string;
  rows: Geography[];
  priority?: boolean;
  inspect: (row: Geography) => void;
}) {
  return (
    <section className="performance-panel">
      <h3>{title}</h3>
      {rows.length ? (
        <ol className="rank-list">
          {rows.map((row) => (
            <li key={row.name}>
              <button type="button" onClick={() => inspect(row)}>
                {row.name}
              </button>
              {priority ? (
                <span>{number.format(row.priority)}</span>
              ) : (
                <Risk band={row.risk.band} />
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p>No eligible locations in this scope.</p>
      )}
    </section>
  );
}

export function Performance({
  query,
  blocksByDistrict,
}: {
  query: string;
  blocksByDistrict: Record<string, string[]>;
}) {
  const [level, setLevel] = useState<"district" | "block">("district");
  const [includeLowSample, setIncludeLowSample] = useState(false);
  const [sort, setSort] = useState<{ column: Column; descending: boolean }>({
    column: "Location",
    descending: false,
  });
  const [selected, setSelected] = useState<Geography | null>(null);
  const result = useQuery({
    queryKey: ["geographies", query, level, includeLowSample],
    queryFn: ({ signal }) =>
      getGeographies(query, level, includeLowSample, signal),
  });
  const trend = useQuery({
    queryKey: ["trend", query],
    queryFn: ({ signal }) => getTrend(query, signal),
  });
  function reviewUrl(row: Geography) {
    const params = new URLSearchParams(query);
    if (level === "block") {
      const district = Object.entries(blocksByDistrict).find(([, blocks]) =>
        blocks.includes(row.name),
      )?.[0];
      if (district) params.set("district", district);
      params.set("block", row.name);
    } else {
      params.set("district", row.name);
      params.delete("block");
    }
    return `/monthly-review?${params}#follow-up`;
  }
  const rows = result.data?.geographies ?? [];
  const ranked = result.data?.ranked ?? [];
  const scored = ranked.filter((row) => row.risk.band !== null);
  const best = [...scored]
    .sort(
      (a, b) =>
        bandOrder(b.risk.band) - bandOrder(a.risk.band) ||
        a.name.localeCompare(b.name),
    )
    .slice(0, 3);
  const worst = [...scored]
    .sort(
      (a, b) =>
        bandOrder(a.risk.band) - bandOrder(b.risk.band) ||
        a.name.localeCompare(b.name),
    )
    .slice(0, 3);
  const { column, descending } = sort;
  const tableRows = [...rows].sort((a, b) => {
    const direction = descending ? -1 : 1;
    if (column === "Location") return direction * a.name.localeCompare(b.name);
    const left = cell(a, column);
    const right = cell(b, column);
    if (left === null) return right === null ? a.name.localeCompare(b.name) : 1;
    if (right === null) return -1;
    return direction * (left - right) || a.name.localeCompare(b.name);
  });
  function sortBy(next: Column) {
    setSort({
      column: next,
      descending: next === column ? !descending : next !== "Location",
    });
  }

  return (
    <section className="performance" aria-label="Geographic performance">
      <section className="performance-panel">
        <h2>Monthly trends</h2>
        {trend.isPending && <output>Loading trends…</output>}
        {trend.isError && (
          <button type="button" onClick={() => void trend.refetch()}>
            Retry trends
          </button>
        )}
        {trend.data && (
          <div className="trend-grid">
            {trend.data.trend.map(({ month, kpis }) => (
              <div key={month}>
                <h3>{monthLabel(month)}</h3>
                {Object.entries(indicators).map(([key, label]) => {
                  const rate = kpis[key as keyof typeof indicators]?.rate;
                  return (
                    <div className="trend-item" key={key}>
                      <span>{label}</span>
                      <strong>{percent(rate)}</strong>
                      {rate != null && (
                        <meter
                          min={0}
                          max={1}
                          value={Math.min(rate, 1)}
                          aria-label={`${label} in ${monthLabel(month)}`}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </section>
      <div className="performance-heading">
        <div>
          <h2>Geographic performance</h2>
          <p>Compare locations in the selected reporting scope.</p>
        </div>
        <label>
          Level{" "}
          <select
            value={level}
            onChange={(event) => {
              setSelected(null);
              setLevel(event.target.value === "block" ? "block" : "district");
            }}
          >
            <option value="district">Districts</option>
            <option value="block">Blocks</option>
          </select>
        </label>
      </div>
      {level === "block" && (
        <label className="sample-toggle">
          <input
            type="checkbox"
            checked={includeLowSample}
            onChange={(event) => setIncludeLowSample(event.target.checked)}
          />{" "}
          Include blocks with fewer than {rules.minBlockSchools} schools in
          rankings
        </label>
      )}
      {result.isPending && (
        <output className="message">Loading locations…</output>
      )}
      {result.isError && (
        <div role="alert" className="message">
          Could not load locations.{" "}
          <button type="button" onClick={() => void result.refetch()}>
            Try again
          </button>
        </div>
      )}
      {result.data && !rows.length && (
        <p className="message">No locations match these filters.</p>
      )}
      {rows.length > 0 && (
        <>
          <section className="performance-panel">
            <h3>Risk distribution</h3>
            <ul className="distribution">
              {[...bands.map(({ name }) => name), null].map((band) => (
                <li key={band ?? "none"}>
                  <Risk band={band} />{" "}
                  <strong>
                    {rows.filter((row) => row.risk.band === band).length}
                  </strong>
                </li>
              ))}
            </ul>
          </section>
          <div className="ranking-grid">
            <Rankings
              title="Highest risk bands"
              rows={worst}
              inspect={setSelected}
            />
            <Rankings
              title="Strongest performance bands"
              rows={best}
              inspect={setSelected}
            />
            <Rankings
              title="Top intervention priorities"
              rows={ranked.filter((row) => row.priority > 0).slice(0, 3)}
              priority
              inspect={setSelected}
            />
          </div>
          <div className="performance-panel geography-table">
            <div className="table-scroll">
              <table>
                <caption>
                  {level === "district" ? "District" : "Block"} indicators ·{" "}
                  {rows.length} locations
                </caption>
                <thead>
                  <tr>
                    {(["Location", ...columns] as const).map((heading) => (
                      <th
                        key={heading}
                        scope="col"
                        aria-sort={
                          column === heading
                            ? descending
                              ? "descending"
                              : "ascending"
                            : undefined
                        }
                      >
                        <button type="button" onClick={() => sortBy(heading)}>
                          {heading}
                          {column === heading && (descending ? " ↓" : " ↑")}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tableRows.map((row) => (
                    <tr key={row.name}>
                      <th scope="row">
                        <button
                          type="button"
                          aria-label={`Explain ${row.name}`}
                          onClick={() => setSelected(row)}
                        >
                          {row.name}
                        </button>
                        {row.lowSample && (
                          <span className="sample-note">Low sample</span>
                        )}
                      </th>
                      {columns.map((heading) => {
                        const value = cell(row, heading);
                        return (
                          <td key={heading}>
                            {heading === "Risk" ? (
                              <Risk band={row.risk.band} />
                            ) : heading === "Participation" ||
                              heading === "Evidence" ||
                              heading === "Attendance" ? (
                              percent(value)
                            ) : value === null ? (
                              "N/A"
                            ) : (
                              number.format(value)
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
      {selected && (
        <Explanation
          reviewUrl={reviewUrl(selected)}
          row={selected}
          close={() => setSelected(null)}
        />
      )}
    </section>
  );
}
