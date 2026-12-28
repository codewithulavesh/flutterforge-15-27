// Match an instruction to delegate this build. Product descriptions can mention
// agents without requesting that the builder run a paid team.
export function requestedTeamSize(prompt: string): number | undefined {
  const directive = /\b(use|assign|delegate to|work with|split (?:the )?work (?:across|between))\s+(?:a\s+)?(?:(\d+|two|three|four|multiple|separate|parallel)\s+agents?\b|(?:team of agents|agent team)\b)/ig;
  for (const match of prompt.matchAll(directive)) {
    const prefix = prompt.slice(0, match.index).trimEnd();
    if (/(?:do not|don't|never|avoid)\s*$/i.test(prefix)) continue;
    const count = match[2]?.toLowerCase();
    if (count && /^\d+$/.test(count)) return Number(count);
    return count === 'two' ? 2 : count === 'three' ? 3 : count === 'four' ? 4 : 0;
  }
}
