import fs from "node:fs";
import path from "node:path";
import Papa from "papaparse";
import { z } from "zod";
import { headers } from "./headers.ts";

const text = z.string().trim().min(1);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const count = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().nonnegative().max(2147483647));
const rate = z
  .string()
  .regex(/^\d+(\.\d+)?$/)
  .transform(Number)
  .pipe(z.number().finite().nonnegative());
const fraction = rate.pipe(z.number().max(1));
const date = z
  .string()
  .date()
  .transform((v) => new Date(`${v}T00:00:00Z`));
const timestamp = z
  .string()
  .regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
  .transform((v) => new Date(`${v.replace(" ", "T")}Z`))
  .pipe(z.date());
const flag = z.enum(["Yes", "No"]).transform((v) => v === "Yes");
const band = z.enum(["On Track", "Behind", "At Risk", "Critical"]);
const districts = text
  .transform((v) => v.split(";").map((d) => d.trim()))
  .pipe(z.array(text));

const school = z
  .tuple([
    month,
    timestamp,
    text,
    text,
    text,
    text,
    flag,
    flag,
    text,
    text,
    count,
    count,
    count,
    count,
    count,
    count,
    count,
    count,
    count,
    count,
    count,
    fraction,
    band,
  ])
  .transform(
    ([
      month,
      submittedAt,
      name,
      schoolCode,
      districtName,
      blockName,
      conducted,
      evidenceSubmitted,
      classesLabel,
      subjectLabel,
      enr6,
      s6,
      m6,
      enr7,
      s7,
      m7,
      enr8,
      s8,
      m8,
      totalEnrollment,
      totalAttendance,
      csvAttendanceRate,
      csvRiskStatus,
    ]) => ({
      districtName,
      blockName,
      name,
      response: {
        schoolCode,
        month,
        submittedAt,
        conducted,
        evidenceSubmitted,
        classesLabel,
        subjectLabel,
        enr6,
        s6,
        m6,
        enr7,
        s7,
        m7,
        enr8,
        s8,
        m8,
        totalEnrollment,
        totalAttendance,
        csvAttendanceRate,
        csvRiskStatus,
      },
    }),
  );
const finance = z
  .tuple([
    text,
    text,
    text,
    date,
    date,
    districts,
    month,
    text,
    count,
    count,
    count,
    rate,
    text,
  ])
  .transform(
    ([
      grantCode,
      donor,
      name,
      periodStart,
      periodEnd,
      coverage,
      month,
      budgetLine,
      approvedUnits,
      monthlyUsed,
      cumulativeUsed,
      csvCumulativeRate,
      note,
    ]) => ({
      grant: { code: grantCode, donor, name, periodStart, periodEnd },
      coverage,
      line: {
        grantCode,
        month,
        budgetLine,
        approvedUnits,
        monthlyUsed,
        cumulativeUsed,
        csvCumulativeRate,
        note,
      },
    }),
  );
const report = z
  .tuple([
    text,
    text,
    text,
    month,
    date,
    date,
    text,
    districts,
    count,
    count,
    fraction,
    count,
    fraction,
    count,
    count,
    fraction,
    band,
    text,
    text,
  ])
  .transform(
    ([
      grantCode,
      donor,
      name,
      month,
      periodEnd,
      dueDate,
      reportStatus,
      coverage,
      sampledSchools,
      completed,
      completionRate,
      withEvidence,
      evidenceRate,
      enrollment,
      attendance,
      attendanceRate,
      riskStatus,
      milestoneSummaryRaw,
      providedDraftText,
    ]) => ({
      donor,
      name,
      coverage,
      report: {
        grantCode,
        month,
        periodEnd,
        dueDate,
        reportStatus,
        milestoneSummaryRaw,
        providedDraftText,
        providedStats: {
          sampledSchools,
          completed,
          completionRate,
          withEvidence,
          evidenceRate,
          enrollment,
          attendance,
          attendanceRate,
          riskStatus,
        },
      },
    }),
  );
const media = z
  .tuple([text, text, text, text, month, text, text, text, text, text, text])
  .transform(
    ([
      recordId,
      type,
      grantCode,
      donor,
      month,
      districtLabel,
      title,
      caption,
      fileName,
      relativePath,
      usageNote,
    ]) => ({
      donor,
      fileName,
      asset: {
        recordId,
        type,
        grantCode,
        month,
        districtLabel,
        title,
        caption,
        relativePath,
        usageNote,
        isSynthetic: true,
      },
    }),
  );

function readCsv<T>(
  file: string,
  expected: readonly string[],
  schema: z.ZodType<T>,
): T[] {
  const { data, errors } = Papa.parse<string[]>(fs.readFileSync(file, "utf8"), {
    skipEmptyLines: "greedy",
  });
  if (errors.length) throw new Error(`${file}: ${errors[0].message}`);
  const [header, ...rows] = data;
  if (JSON.stringify(header) !== JSON.stringify(expected))
    throw new Error(`${file}: changed, missing or reordered header`);
  if (!rows.length) throw new Error(`${file}: empty file`);
  return rows.map((row, i) => {
    const result = schema.safeParse(row);
    if (!result.success)
      throw new Error(`${file} row ${i + 2}: ${result.error.message}`);
    return result.data;
  });
}

export function readPackage(root: string) {
  const primary = path.join(root, "02_Primary_PBL_Data", "csv_exports");
  const grantDir = path.join(root, "03_Grant_Reporting_Evidence");
  const monthly = fs
    .readdirSync(primary)
    .filter((f) => f.endsWith(".csv"))
    .sort();
  if (!monthly.length) throw new Error("No monthly school CSVs");
  const grantFiles = [
    "01_Grant_Profile_and_Finance.csv",
    "02_Grant_Performance_and_Report_Material.csv",
    "03_Evidence_and_Media_Index.csv",
  ];
  const [f, r, m] = grantFiles.map((file) => path.join(grantDir, "csv", file));
  const schools = monthly.flatMap((file) =>
    readCsv(path.join(primary, file), headers.school, school),
  );
  const seen = new Set<string>();
  for (const { response } of schools) {
    const key = JSON.stringify([response.schoolCode, response.month]);
    if (seen.has(key))
      throw new Error(
        `Duplicate school-month: ${response.schoolCode} ${response.month}`,
      );
    seen.add(key);
  }
  const finances = readCsv(f, headers.finance, finance);
  const reports = readCsv(r, headers.report, report);
  const assets = readCsv(m, headers.media, media);
  for (const { asset, fileName } of assets) {
    if (
      path.basename(fileName) !== fileName ||
      fileName.includes("\\") ||
      asset.relativePath !== `images/${fileName}` ||
      !fs.statSync(path.join(grantDir, asset.relativePath)).isFile()
    )
      throw new Error(`Invalid image for ${asset.recordId}`);
  }
  return {
    schools,
    finances,
    reports,
    assets,
    files: [...monthly, ...grantFiles],
  };
}
export type Dataset = ReturnType<typeof readPackage>;
