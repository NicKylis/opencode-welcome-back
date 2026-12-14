import { describe, expect, test } from "bun:test";
import { formatLastActive, formatReport } from "../src/report/format.js";
import { reportFingerprint, shouldShowReport } from "../src/report/deduplicate.js";
import type { ReportData } from "../src/history/types.js";
import { HOUR } from "./fake.js";

const NOW = Date.UTC(2026, 5, 1, 12, 0, 0);

const DATA: ReportData = {
  priorSession: { id: "ses_prev", title: "Projects endpoint", scope: "project", lastActiveAt: NOW - 10 * HOUR },
  lastRequest: { text: "Add pagination to the projects endpoint." },
  status: { status: "partially_completed", evidence: "Pagination implemented, tests were not run." },
  todos: [
    {
      text: "Run the endpoint tests",
      confidence: "explicit",
      kind: "todo",
      source: "user",
      evidence: "remind me to run the endpoint tests",
    },
    {
      text: "Check the empty-results case",
      confidence: "likely",
      kind: "follow-up",
      source: "agent",
      evidence: "Next step: check the empty-results case",
    },
  ],
  suggestedNextStep: "Run the relevant test suite.",
  notes: [],
};

describe("report formatting", () => {
  test("concise report contains the required fields", () => {
    const text = formatReport(DATA, { now: NOW });
    expect(text).toContain("**Welcome back**");
    expect(text).toContain("**Last active:**");
    expect(text).toContain('**Last request:** "Add pagination to the projects endpoint."');
    expect(text).toContain("**Last known status:** Partially completed");
    expect(text).toContain("1. Run the endpoint tests _(explicit)_");
    expect(text).toContain("2. Check the empty-results case _(likely)_");
    expect(text).toContain("**Suggested next step:** Run the relevant test suite.");
    expect(text).toContain("Nothing has been executed.");
  });

  test("never lists more than the configured todos", () => {
    const text = formatReport(DATA, { now: NOW, maxTodos: 1 });
    expect(text).toContain("Run the endpoint tests");
    expect(text).not.toContain("Check the empty-results case");
    expect(text).toContain("1 more not shown");
  });

  test("says so when there are no clear pending todos", () => {
    const text = formatReport({ ...DATA, todos: [] }, { now: NOW });
    expect(text).toContain("No clear pending TODOs found.");
  });

  test("handles a missing prior session without inventing tasks", () => {
    const text = formatReport(
      {
        priorSession: null,
        lastRequest: null,
        status: { status: "unknown" },
        todos: [],
        suggestedNextStep: "Start a new task; there is no prior session to resume.",
        notes: ["Previous session history unavailable."],
      },
      { now: NOW },
    );
    expect(text).toContain("No previous session history was found");
    expect(text).toContain("Previous session history unavailable.");
    expect(text).toContain("Nothing has been executed.");
  });

  test("detailed report exposes scope and evidence", () => {
    const text = formatReport(DATA, { now: NOW, detailed: true });
    expect(text).toContain("**Previous session:** `ses_prev`");
    expect(text).toContain("this project");
    expect(text).toContain('evidence: "remind me to run the endpoint tests"');
  });

  test("formats timestamps relatively", () => {
    expect(formatLastActive(NOW - HOUR, NOW)).toMatch(/^Today, \d{2}:\d{2}$/);
    expect(formatLastActive(NOW - 24 * HOUR, NOW)).toMatch(/^Yesterday, \d{2}:\d{2}$/);
    expect(formatLastActive(NOW - 400 * 24 * HOUR, NOW)).toMatch(/^[A-Z][a-z]{2} \d{1,2}, \d{4}, \d{2}:\d{2}$/);
  });

  test("invalid timestamps never guess", () => {
    expect(formatLastActive(Number.NaN, NOW)).toBe("Unknown");
    expect(formatLastActive(0, NOW)).toBe("Unknown");
  });
});

describe("duplicate prevention", () => {
  test("same report is not shown twice", () => {
    const fingerprint = reportFingerprint(DATA);
    expect(shouldShowReport(undefined, fingerprint)).toBe(true);
    expect(shouldShowReport({ fingerprint, at: NOW }, fingerprint)).toBe(false);
  });

  test("a changed report is shown again", () => {
    const fingerprint = reportFingerprint(DATA);
    const changed = reportFingerprint({ ...DATA, suggestedNextStep: "Something else" });
    expect(shouldShowReport({ fingerprint, at: NOW }, changed)).toBe(true);
  });
});
