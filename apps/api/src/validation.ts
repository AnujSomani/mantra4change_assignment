import { z } from "zod";
import { monthEnd } from "../../../packages/engine/index.ts";

export const month = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .refine((value) => Number(value.slice(0, 4)) >= 100);
export const label = z.string().trim().min(1).max(200);
export const code = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
export const date = z.iso.date();
const grade = z
  .enum(["6", "7", "8"])
  .transform((value) => Number(value) as 6 | 7 | 8);
const subject = z.enum(["Science", "Math"]);
export const scope = z.strictObject({
  district: label.optional(),
  block: label.optional(),
  grade: grade.optional(),
  subject: subject.optional(),
});
export const filters = scope.extend({ month });
export const review = filters.extend({ asOf: date.optional() });
export const geo = filters.extend({
  level: z.enum(["district", "block"]),
  sort: z.enum(["priority", "name", "best", "worst"]).default("priority"),
  includeLowSample: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});
export const explanation = filters.extend({
  level: z.enum(["district", "block"]),
  key: label,
});
export const grantQuery = z.strictObject({ month, asOf: date.optional() });
export const reportInput = grantQuery.extend({
  mode: z.enum(["deterministic", "ai"]).default("deterministic"),
});
export const id = z
  .string()
  .regex(/^[1-9]\d{0,9}$/)
  .transform(Number)
  .pipe(z.number().max(2147483647));
export const actionQuery = z.strictObject({
  month: month.optional(),
  scopeType: label.optional(),
  scopeKey: label.optional(),
  status: label.optional(),
});
export const action = z.strictObject({
  scopeType: label,
  scopeKey: label,
  month,
  title: label,
  ownerRole: label,
  priority: label,
  dueDate: date.transform((value) => new Date(`${value}T00:00:00Z`)),
  status: label,
  linkedMetric: label,
  linkedFactId: label,
  createdBy: label,
});
export const patchAction = action
  .partial()
  .refine(
    (value) => Object.keys(value).length > 0,
    "Provide at least one field",
  );

export function reviewDate(
  month: string,
  supplied?: string,
  configured?: string,
) {
  return supplied ?? configured ?? monthEnd(month);
}
