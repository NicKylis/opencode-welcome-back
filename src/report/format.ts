import { statusLabel } from "../analysis/classify-status.js";
import type { ReportData } from "../history/types.js";

const DISCLAIMER =
  "_These are suggestions based on session history. Nothing has been executed._";

const NO_TODOS = "No clear pending TODOs found.";

export type FormatOptions = {
  detailed?: boolean;
  maxTodos?: number;
  now?: number;
};

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}

function timeOf(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function formatLastActive(timestamp: number, now: number = Date.now()): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "Unknown";
  const then = new Date(timestamp);
  const today = new Date(now);
  const dayDelta = Math.round((startOfDay(today) - startOfDay(then)) / 86_400_000);

  if (dayDelta === 0) return `Today, ${timeOf(then)}`;
  if (dayDelta === 1) return `Yesterday, ${timeOf(then)}`;
  if (dayDelta > 1 && dayDelta < 7) {
    const weekday = then.toLocaleDateString(undefined, { weekday: "long" });
    return `${weekday}, ${timeOf(then)}`;
  }
  const month = then.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  return `${month}, ${timeOf(then)}`;
}

function confidenceSuffix(confidence: "explicit" | "likely"): string {
  return confidence === "explicit" ? "explicit" : "likely";
}

export function formatReport(data: ReportData, options: FormatOptions = {}): string {
  const now = options.now ?? Date.now();
  const detailed = options.detailed ?? false;
  const lines: string[] = ["**Welcome back**", ""];

  if (!data.priorSession) {
    lines.push("No previous session history was found, so there is nothing to summarize.");
    if (data.notes.length > 0) {
      for (const note of data.notes) lines.push(`- ${note}`);
    }
    lines.push("", DISCLAIMER);
    return lines.join("\n");
  }

  lines.push(`- **Last active:** ${formatLastActive(data.priorSession.lastActiveAt, now)}`);

  if (detailed) {
    const scope =
      data.priorSession.scope === "project" ? "this project" : "all projects (no project filter)";
    const title = data.priorSession.title ? ` — "${data.priorSession.title}"` : "";
    lines.push(`- **Previous session:** \`${data.priorSession.id}\` — ${scope}${title}`);
  }

  lines.push(
    data.lastRequest
      ? `- **Last request:** "${data.lastRequest.text}"`
      : "- **Last request:** No user request was recorded in the previous session.",
  );

  const status = statusLabel(data.status.status);
  lines.push(
    data.status.evidence
      ? `- **Last known status:** ${status} — "${data.status.evidence}"`
      : `- **Last known status:** ${status}`,
  );

  const limit = options.maxTodos ?? data.todos.length;
  const todos = data.todos.slice(0, Math.max(0, limit));
  if (todos.length === 0) {
    lines.push(`- **Pending TODOs:** ${NO_TODOS}`);
  } else {
    lines.push("- **Pending TODOs:**");
    todos.forEach((todo, index) => {
      const suffix = `_(${confidenceSuffix(todo.confidence)})_`;
      lines.push(`  ${index + 1}. ${todo.text} ${suffix}`);
      if (detailed) lines.push(`     - evidence: "${todo.evidence}"`);
    });
    if (data.todos.length > todos.length) {
      lines.push(`  - ${data.todos.length - todos.length} more not shown.`);
    }
  }

  lines.push(`- **Suggested next step:** ${data.suggestedNextStep}`);

  if (detailed && data.notes.length > 0) {
    lines.push("- **Notes:**");
    for (const note of data.notes) lines.push(`  - ${note}`);
  }

  lines.push("", DISCLAIMER);
  return lines.join("\n");
}
