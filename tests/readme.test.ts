import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");

describe("readme", () => {
  it("has the reviewer sections", () => {
    expect(readme).toContain("## Design choices");
    expect(readme).toContain("## With more time");
  });

  it("names the seed accounts and the run commands", () => {
    for (const text of [
      "ada@example.com",
      "grace@example.com",
      "docker compose up -d",
      "pnpm install",
      "pnpm test",
    ]) {
      expect(readme).toContain(text);
    }
  });

  it("explains the three design choices", () => {
    const section = sectionAfter(readme, "## Design choices");
    expect(section).toContain("team membership");
    expect(section).toContain("404");
    expect(section).toContain("updatedAt");
  });

  it("says what would change, what would be added, and what would stop", () => {
    const section = sectionAfter(readme, "## With more time");
    expect(section).toContain("### Change");
    expect(section).toContain("### Add");
    expect(section).toContain("### Stop");
  });
});

function sectionAfter(text: string, heading: string) {
  const start = text.indexOf(heading);
  expect(start).toBeGreaterThanOrEqual(0);
  const rest = text.slice(start + heading.length);
  const next = rest.indexOf("\n## ");
  return next === -1 ? rest : rest.slice(0, next);
}
