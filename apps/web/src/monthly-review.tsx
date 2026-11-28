import { monthLabel } from "../../../packages/shared/month.ts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Fact } from "../../../packages/engine/facts.ts";
import {
  getActions,
  getMonthlyReview,
  writeAction,
  type MonthlyReview,
  type SavedAction,
} from "./api.ts";
import { decimal, number, percent } from "./format.ts";

function points(value?: number | null) {
  return value == null ? "N/A" : `${decimal.format(value)} pp`;
}
function formatted(fact: Fact) {
  if (fact.value === null) return "N/A";
  if (typeof fact.value !== "number") return String(fact.value);
  if (fact.unit === "fraction") return percent(fact.value);
  if (fact.unit === "percentage points")
    return `${decimal.format(fact.value)} pp`;
  return number.format(fact.value);
}

function Review({
  review,
  saved,
  ready,
}: {
  review: MonthlyReview;
  saved: SavedAction[];
  ready: boolean;
}) {
  const followUp = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (window.location.hash === "#follow-up") followUp.current?.focus();
  }, []);
  const client = useQueryClient();
  const [copyStatus, setCopyStatus] = useState("");
  const save = useMutation({
    mutationFn: writeAction,
    onSuccess: async () => {
      await client.invalidateQueries({
        queryKey: ["actions", review.filters.month],
      });
    },
  });
  const { filters, ledger, prefix, kpis, risk, change } = review;
  const index = new Map(ledger.map((fact) => [fact.id, fact]));
  const tracked = saved.filter((action) => index.has(action.linkedFactId));
  const candidates = review.recommendations.filter(
    (action) =>
      !tracked.some((item) => item.linkedFactId === action.linkedFactId),
  );
  const actions = [...tracked, ...candidates];
  const scope =
    [
      filters.district,
      filters.block,
      filters.grade && `Grade ${filters.grade}`,
      filters.subject,
    ]
      .filter(Boolean)
      .join(" · ") || "All schools";
  const narrative = [
    `${number.format(kpis.participation.count)} of ${number.format(kpis.schools)} schools participated (${percent(kpis.participation.rate)}). Headline attendance was ${percent(kpis.attendance.rate)}. Overall risk was ${risk.band ?? "unavailable"}.`,
    kpis.evidence
      ? `${number.format(kpis.evidence.count)} schools submitted evidence (${percent(kpis.evidence.rate)}).`
      : "Evidence is available only at school level.",
    change
      ? `Participation changed by ${points(change.participation?.percentagePoints)} and attendance by ${points(change.attendance?.percentagePoints)} compared with the previous month.`
      : "Previous-month comparison unavailable.",
  ];
  const keys = [
    "schools",
    "completed",
    "completion_rate",
    "attendance_rate",
    "risk",
    "evidence",
    "evidence_rate",
    "participation_rate_change",
    "attendance_rate_change",
  ];
  const ids = new Set([
    ...keys.map((key) => `${prefix}.${key}`),
    ...actions.map((action) => action.linkedFactId),
  ]);
  const sources = ledger.filter((fact) => ids.has(fact.id));
  const title = `${monthLabel(filters.month)} · ${scope}`;
  async function copy() {
    const lines = [
      `# Monthly review · ${title}`,
      `Synthetic data · Reviewed ${review.asOf}`,
      ...narrative,
      "## Follow-up actions",
      ...actions.map(
        (a) =>
          `- ${a.scopeKey}: ${a.title} · ${a.ownerRole} · ${a.priority} priority · due ${a.dueDate.slice(0, 10)} · ${a.status} · ${a.linkedFactId}`,
      ),
      "## Source facts",
      ...sources.map(
        (f) =>
          `- ${f.id}: ${formatted(f)} · ${f.formula} · ${f.source} · ${f.rowCount} rows · ${f.asOf}`,
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n\n"));
      setCopyStatus("Monthly review copied.");
    } catch {
      setCopyStatus(
        "Clipboard unavailable. Select the review text to copy it.",
      );
    }
  }
  return (
    <div className="performance monthly-output">
      <section className="performance-panel">
        <h2>{title}</h2>
        <p>Synthetic data · Reviewed {review.asOf}</p>
        {narrative.map((line) => (
          <p key={line}>{line}</p>
        ))}
        <div className="report-actions">
          <button type="button" disabled={!ready} onClick={() => void copy()}>
            Copy as Markdown
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={() => window.print()}
          >
            Print / save PDF
          </button>
        </div>
        <output>{copyStatus}</output>
      </section>
      <section className="performance-panel">
        <h2 className="follow-up-heading" ref={followUp} tabIndex={-1}>
          Follow-up actions
        </h2>
        <p>
          Suggested actions use the highest-priority locations and their
          indicator gaps for {scope} in {monthLabel(filters.month)}. Track an
          action to save its owner and due date.
        </p>
        {!actions.length && (
          <p>No eligible follow-up actions for this scope.</p>
        )}
        {actions.map((action) => {
          const linkedFact = index.get(action.linkedFactId);
          const persisted =
            "id" in action && typeof action.id === "number" ? action.id : null;
          return (
            <article
              className="review-action"
              key={persisted ?? action.linkedFactId}
            >
              <h3>
                {action.scopeKey} · {action.title}
              </h3>
              <p>
                {action.ownerRole} · {action.priority} priority · Due{" "}
                {action.dueDate.slice(0, 10)}
              </p>
              <p>
                Linked metric ·{" "}
                <a href={`#fact-${encodeURIComponent(action.linkedFactId)}`}>
                  {action.linkedMetric}
                  {linkedFact && ` · ${formatted(linkedFact)}`}
                </a>
              </p>
              {persisted === null ? (
                <button
                  type="button"
                  disabled={!ready || save.isPending}
                  onClick={() => save.mutate(action)}
                >
                  Track action
                </button>
              ) : (
                <label>
                  Status{" "}
                  <select
                    value={action.status}
                    disabled={!ready || save.isPending}
                    onChange={(e) =>
                      save.mutate({ id: persisted, status: e.target.value })
                    }
                  >
                    {[
                      ...new Set([
                        "open",
                        "in progress",
                        "done",
                        action.status,
                      ]),
                    ].map((status) => (
                      <option key={status}>{status}</option>
                    ))}
                  </select>
                </label>
              )}
              <span className="print-status">
                {persisted === null ? "Suggested" : action.status}
              </span>
            </article>
          );
        })}
        {save.isError && (
          <p role="alert">Could not save the change. Try again.</p>
        )}
        {save.isSuccess && <output>Action saved.</output>}
      </section>
      <section className="performance-panel table-scroll">
        <h2>Source facts</h2>
        <table>
          <thead>
            <tr>
              {["Metric", "Value", "Formula", "Source", "Rows"].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sources.map((f) => (
              <tr key={f.id} id={`fact-${f.id}`}>
                <th scope="row">
                  {f.label}
                  <small>{f.id}</small>
                </th>
                <td>{formatted(f)}</td>
                <td>{f.formula}</td>
                <td>{f.source}</td>
                <td>{f.rowCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

export function MonthlyReviewView({
  query,
  month,
}: {
  query: string;
  month: string;
}) {
  const review = useQuery({
    queryKey: ["monthly-review", query],
    queryFn: ({ signal }) => getMonthlyReview(query, signal),
  });
  const actions = useQuery({
    queryKey: ["actions", month],
    queryFn: ({ signal }) => getActions(month, signal),
  });
  if (review.isPending) return <output>Loading monthly review…</output>;
  if (review.isError)
    return (
      <button type="button" onClick={() => void review.refetch()}>
        Retry monthly review
      </button>
    );
  if (!review.data.kpis.schools)
    return <p>No school records match these filters.</p>;
  return (
    <>
      {actions.isError && (
        <p role="alert">
          Saved actions could not be loaded.{" "}
          <button type="button" onClick={() => void actions.refetch()}>
            Retry actions
          </button>
        </p>
      )}
      <Review
        review={review.data}
        saved={actions.data?.actions ?? []}
        ready={actions.isSuccess}
      />
    </>
  );
}
