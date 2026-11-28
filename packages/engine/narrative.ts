import type { Fact } from "./facts.ts";

type Paragraph = { text: string; factIds: string[] };

export function factSentence(fact: Fact) {
  let display = String(fact.value ?? "N/A");
  if (fact.unit === "fraction" && typeof fact.value === "number") {
    display = `${(100 * fact.value).toFixed(1)}%`;
  }
  return `${fact.label}: ${display}.`;
}

// Restrict generated claims to complete statements about their cited facts.
// Matching whole statements also checks labels, units, entities and numbers together.
export function validateNarrative(
  paragraphs: Paragraph[],
  ledger: readonly Fact[],
) {
  const byId = new Map(ledger.map((fact) => [fact.id, fact]));
  const cited = new Set<string>();
  for (const paragraph of paragraphs) {
    const statements: string[] = [];
    for (const id of paragraph.factIds) {
      const fact = byId.get(id);
      if (!fact || cited.has(id)) return null;
      cited.add(id);
      statements.push(factSentence(fact));
    }
    if (!statements.length || paragraph.text.trim() !== statements.join(" "))
      return null;
  }
  if (
    !["risk", "attendance_rate", "utilization"].every((key) =>
      ledger.some((f) => f.id.endsWith(`.${key}`) && cited.has(f.id)),
    )
  )
    return null;
  return {
    mode: "ai" as const,
    text: paragraphs.map((p) => p.text.trim()).join("\n\n"),
    factIds: [...cited],
  };
}
