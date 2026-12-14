import type { WelcomeBackConfig } from "../config.js";
import { lastUserMessage, lastActivityAt } from "../history/selector.js";
import type { NormalizedSession, ReportData, ReturnScope } from "../history/types.js";
import { classifyStatus } from "./classify-status.js";
import { extractTodos } from "./extract-todos.js";
import { sanitize } from "./redact.js";

const TESTS_SKIPPED =
  /\btests?\b[^.\n]{0,60}\b(?:not (?:run|executed)|weren'?t run|haven'?t (?:been )?run|didn'?t run|not yet run)\b/i;

export type SummarizeInput = {
  session: NormalizedSession | null;
  scope: ReturnScope;
  config: WelcomeBackConfig;
  notes?: string[];
};

function nextStepFor(data: Omit<ReportData, "suggestedNextStep">): string {
  const explicit = data.todos.find((todo) => todo.confidence === "explicit");
  if (explicit) return explicit.text;

  const blocker = data.todos.find((todo) => todo.kind === "blocker");
  if (blocker) return `Resolve the blocker: ${blocker.text}`;

  const likely = data.todos.find((todo) => todo.confidence === "likely");
  if (likely) return likely.text;

  if (data.status.status === "completed") {
    return "Confirm the previous task is finished and start something new.";
  }
  if (data.status.status === "blocked") {
    return "Re-read the blocker from the previous session before continuing.";
  }
  if (data.lastRequest) {
    return "Re-read the last request and confirm whether any work remains.";
  }
  return "No clear next step; ask the agent to summarize the previous session if needed.";
}

export function summarize(input: SummarizeInput): ReportData {
  const { session, scope, config } = input;
  const notes = [...(input.notes ?? [])];

  if (!session) {
    return {
      priorSession: null,
      lastRequest: null,
      status: { status: "unknown" },
      todos: [],
      suggestedNextStep: "Start a new task; there is no prior session to resume.",
      notes: notes.length > 0 ? notes : ["No previous session history was found for this scope."],
    };
  }

  const request = lastUserMessage(session);
  const lastRequest = request ? { text: sanitize(request.text, 240) } : null;
  const status = classifyStatus(session);
  const todos = extractTodos(session, {
    maxTodos: config.maxTodos,
    showInferred: config.showInferredTodos,
  });

  const testsSkipped = session.messages.some(
    (message) => message.role === "assistant" && TESTS_SKIPPED.test(message.text),
  );
  if (
    testsSkipped &&
    todoMissing(todos, /test/i) &&
    config.maxTodos > todos.length
  ) {
    todos.push({
      text: "Run the tests that were not run yet",
      confidence: "likely",
      kind: "follow-up",
      source: "agent",
      evidence: "The previous session mentioned tests that were not run.",
    });
  }

  const base: Omit<ReportData, "suggestedNextStep"> = {
    priorSession: {
      id: session.id,
      scope,
      lastActiveAt: lastActivityAt(session),
      ...(session.title ? { title: session.title } : {}),
    },
    lastRequest,
    status,
    todos,
    notes,
  };

  return {
    ...base,
    suggestedNextStep:
      testsSkipped && todos.every((todo) => todo.kind !== "blocker")
        ? "Run the relevant test suite."
        : nextStepFor(base),
  };
}

function todoMissing(todos: readonly { text: string }[], pattern: RegExp): boolean {
  return !todos.some((todo) => pattern.test(todo.text));
}
