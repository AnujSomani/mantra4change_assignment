import { createDb } from "../src/db.ts";
import { readPackage } from "./import/read.ts";
import { store } from "./import/store.ts";
const db = createDb();
try {
  const data = readPackage(process.argv[2] ?? "data");
  console.log(
    await db.$transaction((tx) => store(tx, data), {
      timeout: 180000,
      maxWait: 30000,
    }),
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : "Import failed");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
