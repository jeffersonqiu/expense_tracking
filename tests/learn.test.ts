import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { SCHEMA, learnFailure } from "../src/lib/server/learn";

// Anthropic's strict structured output refused the old schema with HTTP 400
// ("Enum value 'personal' does not match ..."). Keep it to supported keywords.
function walk(node: unknown, path: string, bad: string[]) {
  if (!node || typeof node !== "object") return;
  const o = node as Record<string, unknown>;
  for (const k of ["minimum", "maximum", "maxItems", "minLength", "maxLength", "multipleOf", "pattern"]) if (k in o) bad.push(`${path}.${k}`);
  if (Array.isArray(o.enum) && o.enum.includes(null)) bad.push(`${path}.enum has null`);
  for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`, bad);
}

describe("learning request", () => {
  it("schema uses only keywords Anthropic's strict mode accepts", () => {
    const bad: string[] = [];
    walk(SCHEMA, "schema", bad);
    expect(bad).toEqual([]);
  });
  it("failure reasons are short and specific", () => {
    expect(learnFailure("AI learn: HTTP 402: insufficient")).toBe("Out of OpenRouter credits.");
    expect(learnFailure("AI learn: HTTP 400: Provider returned error")).toBe("OpenRouter error 400.");
    expect(learnFailure("TimeoutError: The operation was aborted due to timeout")).toBe("Learning timed out.");
  });
});
