import type { NormalizedMessage, NormalizedSession } from "./types.js";

const PLUGIN_INVOCATION = /^\/welcome-back(?:\s+(?:detailed|--detailed|-d))?\s*$/i;

function isUserRequest(message: NormalizedMessage): boolean {
  return (
    message.role === "user" &&
    !message.synthetic &&
    message.text.trim().length > 0 &&
    !PLUGIN_INVOCATION.test(message.text.trim())
  );
}

export function hasMeaningfulUserActivity(session: NormalizedSession): boolean {
  return session.messages.some(isUserRequest);
}

export function lastUserMessage(session: NormalizedSession): NormalizedMessage | undefined {
  for (let index = session.messages.length - 1; index >= 0; index -= 1) {
    const message = session.messages[index];
    if (message && isUserRequest(message)) return message;
  }
  return undefined;
}

export function lastAssistantMessage(
  session: NormalizedSession,
): NormalizedMessage | undefined {
  for (let index = session.messages.length - 1; index >= 0; index -= 1) {
    const message = session.messages[index];
    if (message?.role === "assistant") return message;
  }
  return undefined;
}

export function lastActivityAt(session: NormalizedSession): number {
  const user = lastUserMessage(session);
  const assistant = lastAssistantMessage(session);
  return Math.max(
    user?.createdAt ?? 0,
    assistant?.createdAt ?? 0,
    session.updatedAt,
  );
}

export type SelectionOptions = {
  currentSessionID?: string;
  projectScoped: boolean;
  projectID?: string;
  directory?: string;
  sessionsToInspect: number;
};

export type SelectionResult = {
  session: NormalizedSession | null;
  scope: "project" | "global" | "none";
};

function normalizeDirectory(value: string): string {
  const trimmed = value.replace(/\/+$/, "");
  return trimmed.length > 0 ? trimmed : "/";
}

export function matchesProject(session: NormalizedSession, options: SelectionOptions): boolean {
  if (options.projectID && session.projectID) {
    return session.projectID === options.projectID;
  }
  if (options.directory && session.directory) {
    return normalizeDirectory(session.directory) === normalizeDirectory(options.directory);
  }
  return false;
}

function byRecency(left: NormalizedSession, right: NormalizedSession): number {
  return right.updatedAt - left.updatedAt || right.createdAt - left.createdAt;
}

export function selectPriorSession(
  sessions: readonly NormalizedSession[],
  options: SelectionOptions,
): SelectionResult {
  const candidates = sessions
    .filter((session) => session.id !== options.currentSessionID)
    .filter((session) => !session.parentID)
    .filter(hasMeaningfulUserActivity)
    .sort(byRecency);

  if (candidates.length === 0) return { session: null, scope: "none" };

  const identityKnown = Boolean(options.projectID || options.directory);
  if (options.projectScoped && identityKnown) {
    const scoped = candidates.filter((session) => matchesProject(session, options));
    if (scoped.length === 0) return { session: null, scope: "none" };
    const window = scoped.slice(0, options.sessionsToInspect);
    return { session: window[0] ?? scoped[0] ?? null, scope: "project" };
  }

  const window = candidates.slice(0, options.sessionsToInspect);
  return { session: window[0] ?? candidates[0] ?? null, scope: "global" };
}
