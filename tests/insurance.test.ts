import { describe, expect, it } from "vitest";
import { keywordCategory } from "../src/lib/pipeline/categorize";

describe("insurance and tech categories", () => {
  it("files insurers as Insurance, before groceries or bills", () => {
    expect(keywordCategory("Prudential A5259985")).toBe("Insurance");
    expect(keywordCategory("NTUC Income Insurance")).toBe("Insurance");
    expect(keywordCategory("AXA Insurance Pte Ltd")).toBe("Insurance");
    expect(keywordCategory("NTUC FairPrice")).toBe("Groceries");
  });
  it("files AI tools as Tech & AI", () => {
    expect(keywordCategory("OpenRouter, Inc")).toBe("Tech & AI");
    expect(keywordCategory("ANTHROPIC* CLAUDE SUB")).toBe("Tech & AI");
  });
});
