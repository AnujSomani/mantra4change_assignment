const formatter = new Intl.DateTimeFormat("en", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function monthLabel(month: string) {
  return formatter.format(new Date(`${month}-01T00:00:00Z`));
}
