import type {
  NormalizedMessage,
  NormalizedSession,
  TodoItem,
  TodoKind,
} from "../history/types.js";
import { collapseWhitespace, sanitize } from "./redact.js";

type Pattern = { test: RegExp; kind: TodoKind; confidence: "explicit" | "likely" };

const USER_PATTERNS: readonly Pattern[] = [
  { test: /^\s*(?:[-*]|\d+[.)])\s*\[ \]\s*(.+)$/, kind: "todo", confidence: "explicit" },
  { test: /\b(?:TODO|FIXME)\s*[:\-]\s*(.+)$/i, kind: "todo", confidence: "explicit" },
  { test: /\bremind me to\s+(.+)$/i, kind: "follow-up", confidence: "explicit" },
  { test: /\bdon'?t forget (?:to\s+)?(.+)$/i, kind: "follow-up", confidence: "explicit" },
  { test: /\bmake sure (?:to|that)\s+(.+)$/i, kind: "follow-up", confidence: "explicit" },
  { test: /\b(?:i|we)(?: still)? (?:need|have|want) to\s+(.+)$/i, kind: "follow-up", confidence: "explicit" },
  { test: /\bnext,?\s+(?:we |i )?(?:need to |should |must )?(.+)$/i, kind: "follow-up", confidence: "explicit" },
  { test: /\balso,?\s+(?:please\s+)?(?:add|fix|change|update|check|test|run|remove)\s+(.+)$/i, kind: "follow-up", confidence: "explicit" },
  { test: /\bafter (?:that|this),?\s+(?:we |i )?(?:need to|should|will)?\s*(.+)$/i, kind: "follow-up", confidence: "explicit" },
];

const ASSISTANT_PATTERNS: readonly Pattern[] = [
  { test: /\b(?:TODO|FIXME)\s*[:\-]\s*(.+)$/i, kind: "todo", confidence: "explicit" },
  { test: /\bnext steps?\s*[:\-]\s*(.+)$/i, kind: "follow-up", confidence: "likely" },
  { test: /\b(?:remaining|outstanding)\s+(?:work|tasks?|items?)\s*[:\-]\s*(.+)$/i, kind: "follow-up", confidence: "likely" },
  { test: /\byou(?:'ll| will)? (?:need|want|have) to\s+(.+)$/i, kind: "follow-up", confidence: "likely" },
  { test: /\bi(?:'ll| will| can)(?: now)? (?:need to |want to |)?(?:add|fix|update|run|check|test|implement|write)\s+(.+)$/i, kind: "follow-up", confidence: "likely" },
  { test: /\bfollow-?up\s*[:\-]\s*(.+)$/i, kind: "follow-up", confidence: "likely" },
  { test: /\bblocked (?:on|by)\s+(.+)$/i, kind: "blocker", confidence: "likely" },
  { test: /\bwaiting (?:on|for)\s+(.+)$/i, kind: "blocker", confidence: "likely" },
  { test: /\bunresolved\s*[:\-]\s*(.+)$/i, kind: "question", confidence: "likely" },
];

const NEGATABLE = /^(?:nothing|none|no (?:pending|remaining|todo)|n\/a)\b/i;

const TESTS_SKIPPED =
  /\btests?\b[^.\n]{0,60}\b(?:not (?:run|executed)|weren'?t run|haven'?t (?:been )?run|didn'?t run|not yet run)\b/i;

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => collapseWhitespace(part.replace(/^[-*•]\s*/, "")))
    .filter((part) => part.length > 0);
}

function pushItem(
  items: TodoItem[],
  message: NormalizedMessage,
  source: "user" | "agent",
  rawText: string,
  pattern: Pattern,
): void {
  for (const segment of rawText.split(/;\s+/)) {
    const text = sanitize(segment, 160);
    if (text.length < 3 || NEGATABLE.test(text)) continue;
    const item: TodoItem = {
      text,
      confidence: pattern.confidence,
      kind: pattern.kind,
      source,
      evidence: sanitize(rawText, 120),
      messageID: message.id,
      createdAt: message.createdAt,
    };
    items.push(item);
  }
}

function matchPatterns(
  items: TodoItem[],
  message: NormalizedMessage,
  source: "user" | "agent",
  patterns: readonly Pattern[],
): void {
  for (const sentence of sentences(message.text)) {
    for (const pattern of patterns) {
      const match = pattern.test.exec(sentence);
      const captured = match?.[1]?.trim();
      if (captured) {
        pushItem(items, message, source, captured, pattern);
        break;
      }
    }
  }
}

function looksLikeQuestion(sentence: string): boolean {
  return sentence.endsWith("?") && sentence.length > 8;
}

function extractQuestions(
  items: TodoItem[],
  message: NormalizedMessage,
  source: "user" | "agent",
): void {
  for (const sentence of sentences(message.text)) {
    if (!looksLikeQuestion(sentence)) continue;
    if (NEGATABLE.test(sentence)) continue;
    items.push({
      text: sanitize(sentence, 160),
      confidence: "likely",
      kind: "question",
      source,
      evidence: sanitize(sentence, 120),
      messageID: message.id,
      createdAt: message.createdAt,
    });
  }
}

export function normalizeTodoKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
}

function rank(item: TodoItem): number {
  const confidenceRank = item.confidence === "explicit" ? 0 : 1;
  const kindRank = { todo: 0, blocker: 1, "follow-up": 2, question: 3 }[item.kind];
  return confidenceRank * 10 + kindRank;
}

export function dedupeTodos(items: readonly TodoItem[]): TodoItem[] {
  const byKey = new Map<string, TodoItem>();
  for (const item of items) {
    const key = normalizeTodoKey(item.text);
    if (!key) continue;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, item);
      continue;
    }
    if (rank(item) < rank(existing)) byKey.set(key, item);
  }
  return [...byKey.values()];
}

export type ExtractTodosOptions = {
  maxTodos: number;
  showInferred: boolean;
};

export function extractTodos(
  session: NormalizedSession,
  options: ExtractTodosOptions,
): TodoItem[] {
  const items: TodoItem[] = [];

  for (const message of session.messages) {
    if (message.role === "user" && !message.synthetic) {
      matchPatterns(items, message, "user", USER_PATTERNS);
      extractQuestions(items, message, "user");
    }
  }

  for (const message of session.messages) {
    if (message.role !== "assistant") continue;
    matchPatterns(items, message, "agent", ASSISTANT_PATTERNS);
    extractQuestions(items, message, "agent");
    if (TESTS_SKIPPED.test(message.text)) {
      items.push({
        text: "Run the tests that were not run yet",
        confidence: "likely",
        kind: "follow-up",
        source: "agent",
        evidence: sanitize(message.text, 120),
        messageID: message.id,
        createdAt: message.createdAt,
      });
    }
  }

  const unique = dedupeTodos(items);
  const filtered = options.showInferred
    ? unique
    : unique.filter((item) => item.confidence === "explicit");

  const sorted = filtered
    .map((item, index) => ({ item, index }))
    .sort((left, right) => {
      const delta = rank(left.item) - rank(right.item);
      if (delta !== 0) return delta;
      const recency = (right.item.createdAt ?? 0) - (left.item.createdAt ?? 0);
      return recency !== 0 ? recency : left.index - right.index;
    })
    .map(({ item }) => item);

  return sorted.slice(0, Math.max(0, options.maxTodos));
}
