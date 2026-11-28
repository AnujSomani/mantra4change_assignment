export const number = new Intl.NumberFormat("en-US");
export const decimal = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
export const percent = (value: number | null | undefined) =>
  value == null ? "N/A" : `${decimal.format(value * 100)}%`;
