import { monthLabel } from "../../../packages/shared/month.ts";
import { Sidebar } from "./sidebar-nav.tsx";
import { ReportModeToggle, useReportMode } from "./report-mode.tsx";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { renderGrantReport } from "../../../packages/engine/report.ts";
import {
  apiBase,
  filterOptionsQuery,
  getGrantFacts,
  saveGrantReport,
} from "./api.ts";
import { number, percent } from "./format.ts";

function GrantMonth({
  code,
  month,
  ai,
}: {
  code: string;
  month: string;
  ai: boolean;
}) {
  const sourcesId = useId();
  const result = useQuery({
    queryKey: ["grant", code, month],
    queryFn: ({ signal }) => getGrantFacts(code, month, signal),
  });
  const save = useMutation({
    mutationFn: () => saveGrantReport(code, month, ai ? "ai" : "deterministic"),
  });
  const [copyStatus, setCopyStatus] = useState("");
  if (result.isPending) return <output>Loading grant facts…</output>;
  if (result.isError)
    return (
      <p role="alert">
        Could not load this grant-month.{" "}
        <button type="button" onClick={() => void result.refetch()}>
          Retry
        </button>
      </p>
    );
  const { facts, reconciliation } = result.data;
  const { finance, risk, ledger } = facts;
  const report = save.data ?? renderGrantReport(facts);
  const sourceFacts = (save.data?.ledger ?? ledger).filter(({ id }) =>
    report.factIds.includes(id),
  );
  const markdown = [
    `# ${code} · ${monthLabel(month)}`,
    "Synthetic data",
    report.text,
    "## Source facts",
    ...sourceFacts.map(
      (f) =>
        `- ${f.id}: ${f.value ?? "N/A"} ${f.unit} · ${f.source} · ${f.formula} · ${f.rowCount} rows · reviewed ${f.asOf}`,
    ),
  ].join("\n\n");
  async function copy() {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopyStatus("Markdown copied.");
    } catch {
      setCopyStatus("Clipboard unavailable. Select and copy the preview text.");
    }
  }
  return (
    <div className="performance">
      <section className="performance-panel report-preview">
        <h2>Donor report preview</h2>
        <p>
          {report.mode === "ai"
            ? "Gemini-generated report"
            : "Deterministic report"}{" "}
          · {monthLabel(month)} · Synthetic assessment data
        </p>
        {save.data?.fallbackReason && (
          <output>Deterministic fallback · {save.data.fallbackReason}</output>
        )}
        <div className="donor-copy">
          {report.text.split("\n\n").map((paragraph) => {
            const [heading, ...lines] = paragraph.split("\n");
            return report.mode === "deterministic" && lines.length ? (
              <section key={heading}>
                <h3>{heading}</h3>
                <p>{lines.join("\n")}</p>
              </section>
            ) : (
              <p key={paragraph}>{paragraph}</p>
            );
          })}
        </div>
        <a className="source-link" href={`#${sourcesId}`}>
          Inspect the {sourceFacts.length} supporting facts
        </a>
        <div className="report-actions">
          <button type="button" onClick={() => void copy()}>
            Copy as Markdown
          </button>
          <button type="button" onClick={() => window.print()}>
            Print to PDF
          </button>
          <button
            type="button"
            disabled={save.isPending || save.isSuccess}
            onClick={() => save.mutate()}
          >
            {ai ? "Generate and save with Gemini" : "Save report"}
          </button>
        </div>
        <output>
          {copyStatus}{" "}
          {save.isSuccess
            ? `Saved draft ${save.data.id}.`
            : save.isError
              ? "Could not save draft. Try again."
              : ""}
        </output>
      </section>
      <section className="performance-panel">
        <h2>Computed facts</h2>
        <p>{facts.coverage.join(" · ")}</p>
        <p>
          <strong>{risk.band ?? "N/A"}</strong> ·{" "}
          {reconciliation.matches
            ? "Reconciled with source report"
            : `Review differences: ${reconciliation.differences.join(", ")}`}
        </p>
        <dl className="grant-facts">
          {ledger
            .filter((f) => f.source.includes("Primary") && f.unit !== "band")
            .map((f) => (
              <div key={f.id}>
                <dt>{f.label}</dt>
                <dd>
                  {f.unit === "fraction"
                    ? percent(typeof f.value === "number" ? f.value : null)
                    : typeof f.value === "number"
                      ? number.format(f.value)
                      : "N/A"}
                </dd>
              </div>
            ))}
        </dl>
        <p>Risk reasons · {facts.reasons.join(", ") || "None"}</p>
        <p>
          Reported status · {facts.reportStatus ?? "N/A"}. {facts.deadline} ·
          reviewed {facts.asOf}.
        </p>
      </section>
      <section className="performance-panel table-scroll">
        <h2>Finance by budget line</h2>
        <p>
          {number.format(finance.cumulative)} of{" "}
          {number.format(finance.approved)} synthetic units used ·{" "}
          {percent(finance.utilization)} utilization ·{" "}
          {percent(finance.expectedPace)} expected pace.
        </p>
        <table>
          <thead>
            <tr>
              {[
                "Budget line",
                "Approved",
                "Monthly use",
                "Cumulative use",
                "Utilization / expected pace",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {facts.budgetLines.map((line) => (
              <tr key={line.name}>
                <th scope="row">{line.name}</th>
                <td>{line.approved}</td>
                <td>{line.monthly}</td>
                <td>{line.cumulative}</td>
                <td>
                  {percent(line.utilization)} / {percent(finance.expectedPace)}
                  <div className="pace-track" aria-hidden="true">
                    <span
                      style={{
                        width: `${Math.min(1, line.utilization ?? 0) * 100}%`,
                      }}
                    />
                    <i style={{ left: `${finance.expectedPace * 100}%` }} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="performance-panel table-scroll">
        <h2>Milestones</h2>
        <table>
          <thead>
            <tr>
              <th>Milestone</th>
              <th>Status</th>
              <th>Owner</th>
            </tr>
          </thead>
          <tbody>
            {facts.milestones.map((m) => (
              <tr key={m.name}>
                <th scope="row">{m.name}</th>
                <td>{m.status}</td>
                <td>{m.ownerRole}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="performance-panel">
        <h2>Evidence gallery</h2>
        {facts.assets.length ? (
          <div className="trend-grid">
            {facts.assets.map((asset) => (
              <figure key={asset.recordId}>
                <a
                  href={`${apiBase}/api/media/${encodeURIComponent(asset.recordId)}`}
                >
                  <img
                    loading="lazy"
                    src={`${apiBase}/api/media/${encodeURIComponent(asset.recordId)}`}
                    alt={asset.title}
                  />
                </a>
                <figcaption>
                  <strong>{asset.title}</strong> · Synthetic
                  <p>{asset.caption}</p>
                </figcaption>
              </figure>
            ))}
          </div>
        ) : (
          <p>No media indexed for this grant-month.</p>
        )}
      </section>
      <section className="performance-panel">
        <h2>Provided-draft audit</h2>
        <p>
          {!facts.draftAudit.sourceText
            ? "No source draft available."
            : facts.draftAudit.conflict
              ? `Contradiction: the source says core indicators are on track. The computed band is ${risk.band}.`
              : "No conflicting “core indicators are on track” claim found."}
        </p>
        {facts.draftAudit.sourceText && (
          <details>
            <summary>Read supplied draft</summary>
            <blockquote>{facts.draftAudit.sourceText}</blockquote>
          </details>
        )}
      </section>
      <section
        id={sourcesId}
        className="performance-panel table-scroll report-sources"
      >
        <h2>Report source facts</h2>
        <table>
          <thead>
            <tr>
              {[
                "Fact ID",
                "Value",
                "Unit",
                "Formula",
                "Source",
                "Rows",
                "Review date",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sourceFacts.map((f) => (
              <tr key={f.id}>
                <th scope="row">{f.id}</th>
                <td>{String(f.value ?? "N/A")}</td>
                <td>{f.unit}</td>
                <td>{f.formula}</td>
                <td>{f.source}</td>
                <td>{f.rowCount}</td>
                <td>{f.asOf}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

export function GrantAssistant() {
  const { enabled } = useReportMode();
  const [params, setParams] = useSearchParams();
  const meta = useQuery(filterOptionsQuery);
  const grants = meta.data?.grants ?? [];
  const months = meta.data?.months ?? [];
  const grant = grants.find((g) => g.code === params.get("grant")) ?? grants[0];
  const month = months.find((m) => m === params.get("month")) ?? months.at(-1);
  return (
    <div className="shell grant-page">
      <Sidebar query={month ? new URLSearchParams({ month }).toString() : ""}>
        {meta.data?.aiAvailable && <ReportModeToggle available />}
        {grant && month && (
          <div className="filter-fields">
            <label className="filter-field">
              Grant
              <select
                value={grant.code}
                onChange={(e) => setParams({ grant: e.target.value, month })}
              >
                {grants.map((g) => (
                  <option key={g.code} value={g.code}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="filter-field">
              Reporting month
              <select
                value={month}
                onChange={(e) =>
                  setParams({ grant: grant.code, month: e.target.value })
                }
              >
                {months.map((m) => (
                  <option key={m} value={m}>
                    {monthLabel(m)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </Sidebar>
      <main className="content">
        <div className="page-heading">
          <div>
            <h1>Grant Assistant</h1>
            <p>
              {grant?.name} {grant && `· ${grant.donor}`}
            </p>
          </div>
        </div>
        {meta.isPending && <output>Loading grants…</output>}
        {meta.isError && (
          <button type="button" onClick={() => void meta.refetch()}>
            Retry grant selection
          </button>
        )}
        {grant && month ? (
          <GrantMonth
            key={`${grant.code}.${month}.${Boolean(enabled && meta.data?.aiAvailable)}`}
            ai={Boolean(enabled && meta.data?.aiAvailable)}
            code={grant.code}
            month={month}
          />
        ) : (
          meta.data && <p>No grant-month available.</p>
        )}
      </main>
    </div>
  );
}
