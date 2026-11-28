# PBL Program Intelligence and Grant Reporting Assistant

[View the live Mantra4Change assignment demo (September 2025)](https://mantra4change.anujdev.in/?month=2025-09)

A program lead can review monthly school participation, inspect a district or block that needs attention, and track a follow-up with its owner and due date. A grant reviewer can produce a donor section covering outcomes, spending, milestones, and supporting evidence. The July–September 2025 dataset, finance units, and media are synthetic.

## Run locally

Use Node.js 24, npm, and a Neon PostgreSQL development database. Run commands from the repository root.

1. Copy `.env.example` to `.env` (PowerShell: `Copy-Item .env.example .env`). Set `DATABASE_URL` to the pooled URL and `DIRECT_URL` to the direct URL for the same database and branch. Keep `AI_ENABLED=false` for the demo.
2. Install and build with `npm ci`, `npm run db:validate`, `npm run db:generate`, then `npm run check`. Run `npm test` for the engine, importer, cache and API tests.
3. Check connectivity with `npm run db:check`. On a fresh development database, run `npm run db:migrate` and `npm run seed`. The importer validates the six CSVs and indexed image paths before writing in a transaction. Re-imports update matching records and add an import audit entry.
4. Run `npm run db:verify`. For the supplied package, expect 2,300 schools, 395 blocks, 6,900 school-month responses, nine grant-month reports and nine media records.
5. In separate terminals, run `npm run dev:api` and `npm run dev:web`. Open [Program Review](http://127.0.0.1:5173). Vite forwards API requests to port 3001. Set `PBL_API_PROXY_TARGET` when using another API port.

## A five-minute review

| View | Try this | What to inspect |
| --- | --- | --- |
| Program review | Select September 2025. Compare headline attendance with attendance among participating schools. | Both rates use 487,336 reported student-sessions. Their different denominators give 60.6% and 65.1%. |
| Monthly review | Open a location’s risk explanation, then choose **Review follow-up actions**. | The selected month, location and grade/subject filters travel with you. Inspect a linked metric, track an action, then change its status. Copy the summary as Markdown for a meeting. |
| Review chat | Ask “How was attendance at School AAKD in September?” then “What about August?” | The rule-based chat retains the school and metric, recomputes the requested month, and displays its matching record count. Try **Meeting brief** for a broader summary. |
| Grant Assistant | Select Grant AA and September 2025. Read the donor preview, then inspect the supporting facts. | 618 of 661 schools participated, 521 submitted evidence, and attendance was 59.52% before display rounding. Compare utilization with expected pace, then copy, print, or save the report. |
| Data health | Check the latest import and reconciliation rows. | All nine supplied grant-month reports match the computed school results. Small blocks and source label discrepancies remain visible. |

## Architecture and data model

React and Vite render the dashboard views. TanStack Query fetches the selected scope through the Express API. Prisma reads PostgreSQL; the TypeScript engine takes typed records and returns KPIs, risk explanations, recommendations and grant facts. The same deterministic engine runs in the tests.

- [Database schema](prisma/schema.prisma). A district contains blocks and schools. Each school has a response per reporting month. Grant coverage connects grants to districts; finance lines, reports, milestones and indexed media supply the reporting context. Saved drafts retain a fact snapshot. Actions record a linked metric and status.
- [Importer](apps/api/scripts/import/read.ts). Numeric attendance by grade and subject drives the filters. Import history and quality notes preserve discrepancies with source labels. School-level evidence is unavailable when either filter is selected.
- [Metrics](packages/engine/metrics.ts). Participation uses participating schools divided by schools in scope. Headline attendance divides reported student-sessions by possible sessions across all schools. Each selected subject contributes one possible session per enrolled student. Empty denominators render as unavailable.
- [Risk and priority rules](packages/engine/config.ts). Classify unrounded rates at 35%, 60% and 75%. The weakest available indicator sets overall risk. Priority weights affected enrollment by severity. Blocks with fewer than five schools are visible and excluded from headline rankings by default. For a live change, edit a threshold here and rerun the boundary tests in `packages/engine/engine.test.ts`.
- [Grant computation](packages/engine/grants.ts). Coverage and month select school outcomes, finance lines, milestones and media. Utilization divides cumulative spending by approved units. Expected spending follows a straight-line schedule. The recorded deadline can be compared to the review date; actual submission time is unavailable.

## Report generation and traceability

The [report renderer](packages/engine/report.ts) assembles the default donor preview from the selected grant-month ledger. Each cited fact has an ID, value, formula, source, row count and review date. The supplied donor draft is available for comparison. Saved drafts preserve the text and supporting facts used at generation time.

Optional model-assisted writing is confined to the grant workflow. When configured, the writer receives the selected fact ledger. The validator checks cited facts and display values, and a provider or validation failure returns the deterministic report. The dashboard calculations, rankings and default preview run entirely with AI off. Tests use a mock provider and cover invented figures and provider failure.

## Tradeoffs and production considerations

The dataset contains aggregate school responses. Attendance measures student-sessions across subjects; it cannot identify individual students or establish why a school missed its target. Enrollment is counted once per school when prioritizing affected students. A block with fewer than five reporting schools stays visible but is excluded from headline rankings by default. Expected spending assumes an even pace over the grant period.

This version is intended for a local assessment. Before multi-user use, add authentication, role-based permissions for report and action writes, and user-level audit history. Keep database credentials server-side. With more reporting periods, benchmark month-scoped database aggregation against the current snapshot approach. A product improvement would be an action history showing whether a follow-up preceded improvement in the next review.

## Performance and verification

The API reads the school metrics and geography in one projected query. Dashboard routes share the same in-flight read and reuse a successful snapshot for 60 seconds per API process. Successful API imports invalidate it immediately. A failed read can be retried. The API logs a request ID, method, route, status and duration. School metrics use synthetic school-level totals.

| Local measurement | Before | After |
| --- | --- | --- |
| First September KPI request to a freshly started API | 4.596 s | 1.030 s |
| Next two requests to the same API | 2.270 s and 2.006 s | 6.3 ms and 5.6 ms |

The k6 run used four virtual users, 20 shared iterations and four parallel GETs per iteration against the local API with its school snapshot already loaded. Across filter options, KPIs, trends and district results, p95 was 127.74 ms and 0 of 80 requests failed. All 100 checks passed. To repeat, set `$env:PORT='31943'` and run `npm run dev:api` in one PowerShell terminal. From the repository root in another terminal, run `k6 run scripts/dashboard-load.js`.

Lighthouse 13.6.0 scored the production Program Review page 93/100 for performance, 100/100 for accessibility and 100/100 for best practices in one local mobile-profile run with a warm API. Browser and database timings vary with the machine and connection.

Prisma CLI, Client and the PostgreSQL adapter use 7.10.1. A scoped npm override selects Effect 3.22.5 for `@prisma/config@7.10.1` to address GHSA-7589-6fvf-x4pw. Review the override when upgrading Prisma. Run `npm ls effect` to inspect the installed tree and `npm audit` to check current advisories.
