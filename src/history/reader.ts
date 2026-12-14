import { hasMeaningfulUserActivity, matchesProject, type SelectionOptions, type SelectionResult } from "./selector.js";
import type { MessageRole, NormalizedMessage, NormalizedSession } from "./types.js";

export type RawSession = {
  id?: string;
  projectID?: string;
  parentID?: string;
  title?: string;
  time?: { created?: number; updated?: number };
  directory?: string;
  location?: { directory?: string };
};

export type RawContentPart = {
  type?: string;
  text?: string;
  state?: { status?: string; error?: { message?: string } };
};

export type RawMessage = {
  id?: string;
  type?: string;
  time?: { created?: number; completed?: number };
  text?: string;
  content?: RawContentPart[];
  finish?: string;
  error?: { message?: string } | string;
  description?: string;
};

export type HistorySource = {
  listSessions: (input: {
    limit: number;
    order: "desc";
    directory?: string;
    project?: string;
  }) => Promise<{ data: readonly RawSession[]; cursor?: { next?: string | null } }>;
  readMessages: (sessionID: string) => Promise<readonly RawMessage[]>;
  getSession?: (sessionID: string) => Promise<RawSession>;
};

const IGNORED_MESSAGE_TYPES = new Set([
  "agent-switched",
  "model-switched",
  "location-switched",
  "compaction",
  "idle",
  "shell",
  "skill",
]);

function errorText(error: RawMessage["error"]): string | undefined {
  if (!error) return undefined;
  if (typeof error === "string") return error;
  return error.message;
}

function assistantText(parts: readonly RawContentPart[] | undefined): string {
  if (!parts) return "";
  return parts
    .filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text?.trim() ?? "")
    .filter((text) => text.length > 0)
    .join("\n");
}

function roleOf(type: string | undefined): MessageRole | null {
  switch (type) {
    case "user":
      return "user";
    case "assistant":
      return "assistant";
    case "system":
      return "system";
    case "synthetic":
      return "synthetic";
    default:
      return null;
  }
}

export function normalizeMessage(raw: RawMessage): NormalizedMessage | null {
  if (!raw || typeof raw.id !== "string") return null;
  if (raw.type && IGNORED_MESSAGE_TYPES.has(raw.type)) return null;

  const role = roleOf(raw.type);
  if (!role) return null;

  const createdAt = raw.time?.created;
  if (typeof createdAt !== "number" || !Number.isFinite(createdAt)) return null;

  const text = role === "assistant" ? assistantText(raw.content) : (raw.text ?? "");
  const message: NormalizedMessage = { id: raw.id, role, createdAt, text };
  if (role === "assistant" && raw.finish) message.finish = raw.finish;
  const failure = role === "assistant" ? errorText(raw.error) : undefined;
  if (failure) message.error = failure;
  if (role === "synthetic") message.synthetic = true;
  return message;
}

export function normalizeSession(
  raw: RawSession,
  messages: readonly RawMessage[],
): NormalizedSession | null {
  if (!raw || typeof raw.id !== "string") return null;
  const updatedAt = raw.time?.updated ?? raw.time?.created;
  const createdAt = raw.time?.created ?? updatedAt;
  if (typeof updatedAt !== "number" || typeof createdAt !== "number") return null;

  const normalizedMessages = messages
    .map(normalizeMessage)
    .filter((message): message is NormalizedMessage => message !== null)
    .sort((left, right) => left.createdAt - right.createdAt);

  const session: NormalizedSession = {
    id: raw.id,
    createdAt,
    updatedAt,
    messages: normalizedMessages,
  };
  if (raw.projectID) session.projectID = raw.projectID;
  if (raw.parentID) session.parentID = raw.parentID;
  if (raw.title) session.title = raw.title;
  const directory = raw.directory ?? raw.location?.directory;
  if (directory) session.directory = directory;
  return session;
}

export type HistoryReader = {
  listRecent: (limit: number) => Promise<NormalizedSession[]>;
  loadSession: (sessionID: string) => Promise<NormalizedSession | null>;
  findPriorSession: (options: SelectionOptions & { maxLoads?: number }) => Promise<SelectionResult>;
};

export type HistoryReaderOptions = {
  directory?: string;
  projectID?: string;
};

export function createHistoryReader(
  source: HistorySource,
  readerOptions: HistoryReaderOptions = {},
): HistoryReader {
  const listRecent = async (limit: number): Promise<NormalizedSession[]> => {
    const query: { limit: number; order: "desc"; directory?: string; project?: string } = {
      limit,
      order: "desc",
    };
    if (readerOptions.directory) query.directory = readerOptions.directory;
    if (readerOptions.projectID) query.project = readerOptions.projectID;

    const page = await source.listSessions(query);
    return (page.data ?? [])
      .map((raw) => normalizeSession(raw, []))
      .filter((session): session is NormalizedSession => session !== null)
      .sort((left, right) => right.updatedAt - left.updatedAt);
  };

  const loadSession = async (sessionID: string): Promise<NormalizedSession | null> => {
    const raw = source.getSession
      ? await source.getSession(sessionID)
      : (await source.listSessions({ limit: 100, order: "desc" })).data.find(
          (session) => session.id === sessionID,
        );
    const messages = await source.readMessages(sessionID);
    if (!raw) {
      const timestamps = messages
        .map((message) => message.time?.created)
        .filter((value): value is number => typeof value === "number");
      const latest = timestamps.length > 0 ? Math.max(...timestamps) : 0;
      return normalizeSession({ id: sessionID, time: { created: latest, updated: latest } }, messages);
    }
    return normalizeSession(raw, messages);
  };

  const findPriorSession = async (
    options: SelectionOptions & { maxLoads?: number },
  ): Promise<SelectionResult> => {
    const metadata = await listRecent(Math.max(options.sessionsToInspect * 4, 16));
    const candidates = metadata.filter(
      (session) => session.id !== options.currentSessionID && !session.parentID,
    );

    const identityKnown = Boolean(options.projectID || options.directory);
    const preferScoped = options.projectScoped && identityKnown;
    const pool = preferScoped
      ? candidates.filter((session) => matchesProject(session, options))
      : candidates;

    const ordered = pool.slice(0, Math.max(1, options.maxLoads ?? 8));
    const meaningful: NormalizedSession[] = [];
    for (const candidate of ordered) {
      try {
        const loaded = await loadSession(candidate.id);
        if (loaded && hasMeaningfulUserActivity(loaded)) meaningful.push(loaded);
      } catch {
        continue;
      }
      if (meaningful.length >= options.sessionsToInspect) break;
    }

    const session = meaningful.slice(0, options.sessionsToInspect)[0] ?? null;
    if (!session) return { session: null, scope: "none" };
    return { session, scope: preferScoped ? "project" : "global" };
  };

  return { listRecent, loadSession, findPriorSession };
}
