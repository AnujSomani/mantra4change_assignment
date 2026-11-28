export function parseMilestones(summary: string) {
  return summary.split("|").map((part) => {
    const match = /^(.+?):\s*(.+?)\s*\(([^()]+)\)$/.exec(part.trim());
    if (!match) throw new Error(`Invalid milestone: ${part}`);
    return {
      name: match[1].trim(),
      status: match[2].trim(),
      ownerRole: match[3].trim(),
    };
  });
}
