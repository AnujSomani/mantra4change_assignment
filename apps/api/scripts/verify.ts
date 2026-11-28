import { createDb } from "../src/db.ts";
const db = createDb();
try {
  const [
    schools,
    blocks,
    responses,
    didNotRun,
    financeGroups,
    media,
    reportMonths,
  ] = await db.$transaction([
    db.school.count(),
    db.block.count(),
    db.monthlyResponse.count(),
    db.monthlyResponse.count({ where: { conducted: false } }),
    db.financeLine.findMany({
      distinct: ["grantCode", "month"],
      select: { grantCode: true, month: true },
    }),
    db.mediaAsset.count(),
    db.grantMonthReport.count(),
  ]);
  const actual = {
    schools,
    blocks,
    responses,
    didNotRun,
    financeGroups: financeGroups.length,
    media,
    reportMonths,
  };
  console.table(actual);
  const expected = {
    schools: 2300,
    blocks: 395,
    responses: 6900,
    didNotRun: 1195,
    financeGroups: 9,
    media: 9,
    reportMonths: 9,
  };
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error(
      "Database counts differ from the original July–September package.",
    );
  console.log("Original assignment counts verified.");
} finally {
  await db.$disconnect();
}
