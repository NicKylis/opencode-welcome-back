import { describe, expect, test } from "bun:test";
import { dedupeTodos, extractTodos, normalizeTodoKey } from "../src/analysis/extract-todos.js";
import { redact, sanitize, truncate } from "../src/analysis/redact.js";
import type { NormalizedSession, TodoItem } from "../src/history/types.js";

function session(messages: Array<{ role: "user" | "assistant"; text: string }>): NormalizedSession {
  return {
    id: "s1",
    createdAt: 1,
    updatedAt: 2,
    messages: messages.map((message, index) => ({
      id: `m${index}`,
      role: message.role,
      createdAt: index + 1,
      text: message.text,
      ...(message.role === "assistant" ? { finish: "stop" } : {}),
    })),
  };
}

const OPTIONS = { maxTodos: 5, showInferred: true };

describe("todo extraction", () => {
  test("keeps an explicit user reminder", () => {
    const todos = extractTodos(
      session([
        { role: "user", text: "remind me to add tests for the new endpoint" },
        { role: "assistant", text: "Pagination implemented." },
      ]),
      OPTIONS,
    );
    const match = todos.find((todo) => /add tests/i.test(todo.text));
    expect(match?.confidence).toBe("explicit");
    expect(match?.source).toBe("user");
  });

  test("an unaccepted agent suggestion is not a confirmed commitment", () => {
    const todos = extractTodos(
      session([{ role: "assistant", text: "Next step: refactor the repository layer." }]),
      OPTIONS,
    );
    const match = todos.find((todo) => /refactor/i.test(todo.text));
    expect(match?.confidence).toBe("likely");
    expect(match?.source).toBe("agent");
  });

  test("reports no todos when nothing actionable is present", () => {
    const todos = extractTodos(
      session([
        { role: "user", text: "What does this function do?" },
        { role: "assistant", text: "It parses the config file and returns defaults." },
      ]),
      OPTIONS,
    );
    const actionable = todos.filter((todo) => todo.kind !== "question");
    expect(actionable).toHaveLength(0);
  });

  test("deduplicates repeated items and keeps the stronger confidence", () => {
    const items: TodoItem[] = [
      {
        text: "Run the tests",
        confidence: "likely",
        kind: "follow-up",
        source: "agent",
        evidence: "next step",
      },
      {
        text: "run the tests!",
        confidence: "explicit",
        kind: "todo",
        source: "user",
        evidence: "TODO: run the tests",
      },
    ];
    const deduped = dedupeTodos(items);
    expect(deduped).toHaveLength(1);
    expect(deduped[0]?.confidence).toBe("explicit");
  });

  test("caps the number of todos", () => {
    const text = ["TODO: one", "TODO: two", "TODO: three", "TODO: four"].join("\n");
    const todos = extractTodos(session([{ role: "user", text }]), { maxTodos: 2, showInferred: true });
    expect(todos).toHaveLength(2);
  });

  test("hides inferred items when disabled", () => {
    const todos = extractTodos(
      session([
        { role: "user", text: "TODO: run migrations" },
        { role: "assistant", text: "Next step: seed the database." },
      ]),
      { maxTodos: 5, showInferred: false },
    );
    expect(todos.every((todo) => todo.confidence === "explicit")).toBe(true);
  });

  test("flags tests that were explicitly not run", () => {
    const todos = extractTodos(
      session([
        { role: "user", text: "Add pagination." },
        { role: "assistant", text: "Pagination is implemented, but the endpoint tests were not run." },
      ]),
      OPTIONS,
    );
    expect(todos.some((todo) => /tests/i.test(todo.text))).toBe(true);
  });

  test("normalizes todo keys for comparison", () => {
    expect(normalizeTodoKey("Run the TESTS!")).toBe(normalizeTodoKey("run the tests"));
  });
});

describe("redaction", () => {
  test("masks api keys, bearer tokens and assignments", () => {
    const input =
      "Use sk-abcdefghijklmnop1234 and Authorization: Bearer abcdef1234567890, GITHUB_TOKEN=ghp_aaaaaaaaaaaa";
    const output = redact(input);
    expect(output).not.toContain("sk-abcdefghijklmnop1234");
    expect(output).not.toContain("abcdef1234567890");
    expect(output).not.toContain("ghp_aaaaaaaaaaaa");
    expect(output).toContain("[redacted]");
  });

  test("masks credentials embedded in URLs", () => {
    expect(redact("https://user:pass@example.com/repo")).toBe(
      "https://[redacted]@example.com/repo",
    );
  });

  test("truncates long text on a word boundary", () => {
    const output = truncate("alpha beta gamma delta", 12);
    expect(output.length).toBeLessThanOrEqual(12);
    expect(output.endsWith("…")).toBe(true);
  });

  test("sanitize combines redaction and truncation", () => {
    const output = sanitize(`API_KEY=secretvalue ${"x".repeat(100)}`, 40);
    expect(output).not.toContain("secretvalue");
    expect(output.length).toBeLessThanOrEqual(40);
  });
});
