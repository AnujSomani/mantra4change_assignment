import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  scenarios: {
    dashboard: {
      executor: "shared-iterations",
      vus: 4,
      iterations: 20,
      maxDuration: "90s",
    },
  },
  thresholds: { http_req_failed: ["rate==0"], checks: ["rate==1"] },
};
const base = "http://127.0.0.1:31943/api";
const routes = [
  "meta/filters",
  "review/kpis?month=2025-09",
  "review/trend?month=2025-09",
  "review/geo?month=2025-09&level=district",
];
export default function () {
  const responses = http.batch(
    routes.map((route) => ["GET", `${base}/${route}`]),
  );
  for (const response of responses)
    check(response, { "HTTP 200": (r) => r.status === 200 });
  check(responses[1], {
    "September schools": (r) => r.json("kpis.schools") === 2300,
  });
  sleep(1);
}
