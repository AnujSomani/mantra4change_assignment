import { monthLabel } from "../../../packages/shared/month.ts";
import { z } from "zod";
import {
  computeKpis,
  previousMonth,
  type SchoolRow,
} from "../../../packages/engine/metrics.ts";
import { explainGeo } from "../../../packages/engine/geography.ts";
import { month, label } from "./validation.ts";

const topics = [
  "brief",
  "attendance",
  "participation",
  "evidence",
  "enrollment",
  "risk",
] as const;
const contextSchema = z.strictObject({
  month: month.optional(),
  school: label.optional(),
  district: label.optional(),
  block: label.optional(),
  grade: z.union([z.literal(6), z.literal(7), z.literal(8)]).optional(),
  subject: z.enum(["Math", "Science"]).optional(),
  topic: z.enum(topics).optional(),
});
export const chatRequest = z.strictObject({
  question: z.string().trim().min(1).max(500),
  context: contextSchema.default({}),
});
export type ChatContext = z.infer<typeof contextSchema>;
type Topic = (typeof topics)[number];
const format = new Intl.NumberFormat("en-US");
const rates = (rate: number | null) =>
  rate === null ? "unavailable" : `${(rate * 100).toFixed(1)}%`;
const patterns: Record<Topic, RegExp> = {
  brief:
    /\b(brief|summary|summari[sz]e|overview|details?|performance|doing|report)\b/i,
  attendance: /\b(attend(?:ance|ed)?|student.sessions?)\b/i,
  participation:
    /\b(participat\w*|completed?|conducted|ran|school count|how many schools)\b/i,
  evidence: /\b(evidence|submitted|submissions?)\b/i,
  enrollment: /\b(enrol\w*|students?)\b/i,
  risk: /\b(risk|band|gap|priority|follow.up)\b/i,
};
const help =
  "Ask about attendance, enrollment, participation, evidence or risk. You can also ask for a meeting brief or compare two reporting months.";
function dates(question: string, available: string[], current: string) {
  const requested = new Set<string>();
  for (const [iso] of question.matchAll(/\b\d{4}-\d{2}\b/g)) requested.add(iso);
  const names =
    "january february march april may june july august september october november december".split(
      " ",
    );
  for (const [i, name] of names.entries()) {
    const match = new RegExp(
      "\\b(?:" +
        name +
        "|" +
        name.slice(0, 3) +
        (i === 8 ? "|sept" : "") +
        ")\\.?\\b(?:\\s+(\\d{4}))?",
      "i",
    ).exec(question);
    if (!match) continue;
    const suffix = `-${String(i + 1).padStart(2, "0")}`;
    const candidates = available.filter((m) => m.endsWith(suffix));
    if (!match[1] && candidates.length > 1)
      return {
        error:
          "Which year? Use a reporting month such as " +
          candidates.at(-1) +
          ".",
      };
    requested.add(
      match[1]
        ? match[1] + suffix
        : (candidates[0] ?? current.slice(0, 4) + suffix),
    );
  }
  const relative = /\b(last|previous|prior) month\b/i.test(question);
  if (/\b(latest|most recent)\b/i.test(question))
    requested.add(available[available.length - 1]);
  const explicit = requested.size > 0;
  if (!explicit && /\b\d{4}\b/.test(question))
    return { error: "Please specify a reporting month and year." };
  const compare = /\b(compare|comparison|change[ds]?|difference)\b/i.test(
    question,
  );
  if (relative) {
    const anchor = [...requested].at(-1) ?? current;
    requested.add(previousMonth(anchor));
    if (compare) requested.add(anchor);
  }
  const allMonths = /\b(all months|trend|over time)\b/i.test(question);
  if (!requested.size && allMonths)
    return { months: available, specified: true };
  if (!requested.size) requested.add(current);
  if (compare && !relative && requested.size === 1)
    requested.add(previousMonth([...requested][0]));
  const missing = [...requested].filter((m) => !available.includes(m));
  return missing.length
    ? {
        error:
          "No imported records for " +
          missing.join(", ") +
          ". Available months: " +
          available.join(", ") +
          ".",
      }
    : { months: [...requested].sort(), specified: explicit || relative };
}

export function answerReview(
  rows: readonly SchoolRow[],
  { question, context }: z.infer<typeof chatRequest>,
) {
  const clarify = (message: string) => ({ context, message, answers: [] });
  const months = [...new Set(rows.map((r) => r.response.month))].sort();
  if (!months.length)
    return clarify("There are no imported reporting months yet.");
  const period = dates(
    question,
    months,
    context.month ?? months[months.length - 1],
  );
  if (!period.months) return clarify(period.error);
  const next: ChatContext = { ...context };
  if (
    /\b(all schools|whole program|statewide|program.wide)\b/i.test(question)
  ) {
    delete next.school;
    delete next.district;
    delete next.block;
  }
  if (/\b(all grades|all classes)\b/i.test(question)) delete next.grade;
  if (/\ball subjects\b/i.test(question)) delete next.subject;
  const grade = /\b(?:grade|class)\s*(\d+)\b/i.exec(question);
  if (grade) {
    const value = Number(grade[1]);
    if (value !== 6 && value !== 7 && value !== 8)
      return clarify("The source records cover grades 6, 7 and 8.");
    next.grade = value;
  }
  if (/\bmath(?:s|ematics)?\b/i.test(question)) next.subject = "Math";
  if (/\bscience\b/i.test(question)) next.subject = "Science";
  if (/\bscience\b/i.test(question) && /\bmath(?:s|ematics)?\b/i.test(question))
    delete next.subject;
  const district = /\bdistrict\s+([a-z]+)\b/i.exec(question);
  const block = /\bblock\s+(\d+)\b/i.exec(question);
  if (district) {
    const found = rows.find(
      (r) =>
        r.districtName.toLowerCase() ===
        `district ${district[1].toLowerCase()}`,
    );
    if (!found)
      return clarify(
        "I couldn't match that district. Use its full label from Program review.",
      );
    next.district = found.districtName;
    delete next.school;
    delete next.block;
  }
  if (block) {
    const choices = [
      ...new Set(
        rows
          .filter((r) => !next.district || r.districtName === next.district)
          .map((r) => r.blockName),
      ),
    ].filter(
      (name) => Number(/Block\s+(\d+)$/i.exec(name)?.[1]) === Number(block[1]),
    );
    if (choices.length !== 1)
      return clarify("Please include the district with the block number.");
    next.block = choices[0];
    delete next.school;
  }
  const identifiers = question.match(/\bSYN-[\w-]+/gi) ?? [];
  const names = [...question.matchAll(/\bschool\s+([a-z]+)\b/gi)]
    .map((m) => m[1])
    .filter(
      (n) =>
        !/^(count|attendance|participation|risk|enrollment|evidence|performance|in|for|did|has|with|reported|report|was|name|code|level|data|details|summary)$/i.test(
          n,
        ),
    );
  if (identifiers.length || names.length) {
    const specified = identifiers.length
      ? identifiers
      : names.map((n) => `School ${n}`);
    const matches = specified.map((term) =>
      rows.filter(
        (r) =>
          r.response.schoolCode.toLowerCase() === term.toLowerCase() ||
          r.name?.toLowerCase() === term.toLowerCase(),
      ),
    );
    if (matches.some((group) => !group.length))
      return clarify(
        "I couldn't match that school. Choose its name or code in the sidebar.",
      );
    const codes = new Set(matches.flat().map((r) => r.response.schoolCode));
    if (codes.size !== 1)
      return clarify(
        "Select one school code so I can report the correct records.",
      );
    next.school = [...codes][0];
    delete next.district;
    delete next.block;
  }
  if (
    /\b(teacher|weather|budget|grant|finance|donor|salary|staffing|forecast|predict)\w*/i.test(
      question,
    )
  )
    return clarify(
      "This chat covers recorded school outcomes. Grant finances and milestones are available in Grant Assistant.",
    );
  const requested = topics.filter((topic) => patterns[topic].test(question));
  const contextual =
    period.specified ||
    period.months.length > 1 ||
    Object.keys(next).some(
      (k) => next[k as keyof ChatContext] !== context[k as keyof ChatContext],
    ) ||
    /\b(what about|how about|month|compare|trend)\b/i.test(question) ||
    /\b\d{4}-\d{2}\b/.test(question);
  if (!requested.length && !contextual) return clarify(help);
  const selected = requested.length ? requested : [context.topic ?? "brief"];
  next.topic = selected.length === 1 ? selected[0] : "brief";
  const schoolRows = next.school
    ? rows.filter((r) => r.response.schoolCode === next.school)
    : rows;
  if (next.school && !schoolRows.length)
    return clarify("That school is unavailable. Choose another school.");
  const scope = [
    next.school
      ? [schoolRows[0]?.name, next.school].filter(Boolean).join(" · ")
      : (next.block ?? next.district ?? "All schools"),
    next.grade && `Grade ${next.grade}`,
    next.subject,
  ]
    .filter(Boolean)
    .join(" · ");
  const answers = period.months.map((month) => {
    const k = computeKpis(schoolRows, { ...next, month });
    const risk = explainGeo(k);
    const lines: string[] = [];
    const show = (topic: Topic) =>
      selected.includes("brief") || selected.includes(topic);
    if (!k.schools)
      lines.push(
        "No school responses match this scope for the selected month.",
      );
    else {
      if (show("attendance"))
        lines.push(
          "Attendance was " +
            rates(k.attendance.rate) +
            " (" +
            format.format(k.attendance.count) +
            " of " +
            format.format(k.attendance.possible) +
            " possible student-sessions).",
        );
      if (show("enrollment"))
        lines.push(
          "Reported enrollment was " +
            format.format(k.enrollment) +
            " students.",
        );
      if (show("participation"))
        lines.push(
          format.format(k.participation.count) +
            " of " +
            format.format(k.schools) +
            " schools participated (" +
            rates(k.participation.rate) +
            ").",
        );
      if (show("evidence"))
        lines.push(
          k.evidence
            ? format.format(k.evidence.count) +
                " of " +
                format.format(k.schools) +
                " schools submitted evidence (" +
                rates(k.evidence.rate) +
                ")."
            : "Evidence is recorded at school level and is unavailable by grade or subject.",
        );
      if (show("risk")) {
        const weakest = risk.drivers.filter(
          (d) => d.band && d.band === risk.band,
        );
        lines.push(
          "Overall performance: " +
            (risk.band ?? "unavailable") +
            ". " +
            (weakest.length
              ? "Lowest indicator band: " +
                weakest.map((d) => d.name).join(", ") +
                "."
              : ""),
        );
        const driver = weakest.find((d) => d.gap);
        if (driver?.gap)
          lines.push(
            "Meeting question: what would help close the " +
              driver.name +
              " gap of " +
              format.format(driver.gap.additional) +
              (driver.name === "attendance"
                ? " student-sessions"
                : " schools") +
              " to reach " +
              driver.gap.band +
              "?",
          );
      }
    }
    return {
      month,
      scope,
      lines,
      rows: k.schools,
      source: `Primary PBL school responses · ${monthLabel(month)}`,
    };
  });
  next.month = period.months[period.months.length - 1];
  return {
    context: next,
    message: /\bwhy\b/i.test(question)
      ? "These records show measured outcomes. They do not record causes."
      : "",
    answers,
  };
}
