import { monthLabel } from "../../../packages/shared/month.ts";
import { Sidebar } from "./sidebar-nav.tsx";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { getDataHealth } from "./api.ts";
import { number } from "./format.ts";

const labels: Record<string, string> = {
  DATA_LABEL_MISMATCH: "Grade or subject label disagrees with attendance",
  DERIVED_VALUE_MISMATCH: "Source total differs from calculated value",
  FIN_RECON_DIFF: "Cumulative spending differs from summed monthly spending",
};
export function DataHealth() {
  const [params] = useSearchParams();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["data-health"],
    queryFn: ({ signal }) => getDataHealth(signal),
  });
  return (
    <div className="shell">
      <Sidebar query={params.toString()}></Sidebar>
      <main className="content">
        <h1>Data health</h1>
        <p>Quality checks for the synthetic assessment dataset.</p>
        {isPending && <output>Checking the latest import…</output>}
        {isError && (
          <p role="alert">
            Could not load data health.{" "}
            <button type="button" onClick={() => void refetch()}>
              Try again
            </button>
          </p>
        )}
        {data && (
          <>
            <section className="performance-panel">
              <h2>Latest import</h2>
              {data.audit.latest ? (
                <p>
                  {number.format(data.audit.latest.rowsRead)} rows read ·{" "}
                  {number.format(data.audit.latest.rowsUpserted)} rows written
                </p>
              ) : (
                <p>No recorded import.</p>
              )}
              {data.audit.issueCounts.length ? (
                <ul>
                  {data.audit.issueCounts.map((issue) => (
                    <li key={issue.code + issue.severity}>
                      {labels[issue.code] ?? issue.code} · {issue.severity} ·{" "}
                      {number.format(issue.count)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No quality notes recorded.</p>
              )}
              <p>
                Grade and subject filters use numeric attendance. Finance
                differences of one unit are recorded as rounding notes.
              </p>
            </section>
            <section className="performance-panel">
              <h2>Small blocks</h2>
              {data.month ? (
                <p>
                  In {monthLabel(data.month)}, {data.lowSample} of {data.blocks}{" "}
                  blocks fall below the headline ranking threshold.
                </p>
              ) : (
                <p>No school records available.</p>
              )}
            </section>
            <section className="performance-panel">
              <h2>Grant reconciliation</h2>
              {data.reports.length ? (
                <div className="table-scroll">
                  <table>
                    <caption>
                      Source reports compared with school records
                    </caption>
                    <thead>
                      <tr>
                        <th>Grant</th>
                        <th>Month</th>
                        <th>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.reports.map((r) => (
                        <tr key={r.code + r.month}>
                          <th scope="row">{r.code}</th>
                          <td>{monthLabel(r.month)}</td>
                          <td>
                            {r.differences.length
                              ? r.differences.join(", ")
                              : "Matches"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>No grant reports available.</p>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
