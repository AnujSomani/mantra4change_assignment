import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";
import { readPackage } from "./read.ts";

const source = fileURLToPath(new URL("../../../../data/", import.meta.url));
const root = mkdtempSync(path.join(tmpdir(), "pbl-import-"));
const primary = path.join(root, "02_Primary_PBL_Data", "csv_exports");
const extra = path.join(primary, "October.csv");
let header: string, row: string;
beforeAll(() => {
  cpSync(source, root, { recursive: true });
  [header, row] = readFileSync(
    path.join(primary, "PBL_School_Response_Data_September_2025.csv"),
    "utf8",
  ).split(/\r?\n/);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));
it("accepts a new reporting month", () => {
  writeFileSync(
    extra,
    [header, row.replaceAll("2025-09", "2025-10")].join("\n"),
  );
  expect(
    readPackage(root).schools.some((s) => s.response.month === "2025-10"),
  ).toBe(true);
});
it("rejects a duplicate school and month across files", () => {
  writeFileSync(extra, [header, row].join("\n"));
  expect(() => readPackage(root)).toThrow(/Duplicate school-month/);
});
it.each(["Month,", ""])(
  "rejects a renamed or missing header",
  (replacement) => {
    writeFileSync(
      extra,
      [header.replace("Reporting Month,", replacement), row].join("\n"),
    );
    expect(() => readPackage(root)).toThrow(
      /October.csv: changed, missing or reordered header/,
    );
  },
);
