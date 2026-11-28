import { createDb } from "../src/db.ts";

const db = createDb();
try {
  const [row] = await db.$queryRaw<{ result: number }[]>`SELECT 1 AS result`;
  if (row?.result !== 1) throw new Error("Unexpected database response");
  console.log("PostgreSQL connection OK");
} finally {
  await db.$disconnect();
}
