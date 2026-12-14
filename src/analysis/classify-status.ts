import type { NormalizedMessage, NormalizedSession, StatusResult } from "../history/types.js";
import { lastAssistantMessage, lastUserMessage } from "../history/selector.js";
import { sanitize } from "./redact.js";

const COMPLETION =
  /\b(?:all done|done|completed|complete|finished|all set|implemented|added|fixed|created|updated|refactored|now passing|tests? pass(?:es|ed)?|works now|ready)\b/i;

const BLOCKER =
  /\b(?:blocked|blocker|cannot continue|unable to continue|waiting (?:on|for)|need (?:you|your|input|clarification)|which (?:one|approach)|please (?:confirm|choose|decide))\b/i;

const UNFINISHED =
  /\b(?:not (?:yet )?(?:run|tested|verified|done|finished)|still need|remain(?:s|ing)|left to do|haven'?t|didn'?t)\b/i;

function lastToolFailure(message: NormalizedMessage): boolean {
  return /\btool (?:call )?failed\b/i.test(message.text) || /error:/i.test(message.text);
}

export function classifyStatus(session: NormalizedSession): StatusResult {
  const assistant = lastAssistantMessage(session);
  const user = lastUserMessage(session);

  if (!assistant) {
    if (user) {
      return {
        status: "unknown",
        evidence: "A request was sent, but no assistant response was recorded.",
      };
    }
    return { status: "unknown" };
  }

  const evidenceText = sanitize(assistant.error ?? assistant.text, 160);

  if (assistant.error) {
    return { status: "blocked", evidence: evidenceText || "The last turn ended with an error." };
  }

  if (assistant.finish === "error") {
    return { status: "blocked", evidence: evidenceText || "The last turn ended with an error." };
  }

  if (BLOCKER.test(assistant.text)) {
    return { status: "blocked", evidence: evidenceText || "The assistant reported a blocker." };
  }

  if (assistant.finish === "tool-calls") {
    if (lastToolFailure(assistant)) {
      return { status: "blocked", evidence: evidenceText || "A tool call failed before the turn ended." };
    }
    return { status: "in_progress", evidence: "The last turn stopped mid tool loop." };
  }

  if (assistant.finish === "length") {
    return {
      status: "partially_completed",
      evidence: evidenceText || "The last response hit the output limit.",
    };
  }

  if (assistant.finish === "content-filter") {
    return { status: "unknown", evidence: evidenceText || "The last response was filtered." };
  }

  if (UNFINISHED.test(assistant.text)) {
    return {
      status: "partially_completed",
      evidence: evidenceText || "The assistant described work that was still outstanding.",
    };
  }

  if (COMPLETION.test(assistant.text)) {
    return { status: "completed", evidence: evidenceText || "The assistant reported the work as done." };
  }

  if (assistant.finish === "stop") {
    return {
      status: "unknown",
      evidence: evidenceText || "The turn ended without an explicit completion signal.",
    };
  }

  if (!assistant.finish) {
    return { status: "in_progress", evidence: "The last turn never recorded a finish reason." };
  }

  return { status: "unknown", evidence: evidenceText };
}

export function statusLabel(status: StatusResult["status"]): string {
  switch (status) {
    case "completed":
      return "Completed";
    case "partially_completed":
      return "Partially completed";
    case "blocked":
      return "Blocked";
    case "in_progress":
      return "Still in progress";
    default:
      return "Unknown";
  }
}
