import type { RawMessage, RawSession } from "../src/history/reader.js";
import { createWelcomeBack, type WelcomeBack, type WelcomeBackContext } from "../src/lifecycle.js";

export type FakeSession = {
  meta: RawSession;
  messages: RawMessage[];
};

export type FakeHarness = {
  welcomeBack: WelcomeBack;
  ctx: WelcomeBackContext;
  shown: Array<{
    sessionID: string;
    text: string;
    description?: string;
    metadata?: Record<string, string>;
  }>;
  clock: { now: number };
  advance: (ms: number) => void;
  seed: (sessions: FakeSession[]) => void;
  seedActivity: (at: number, sessionID?: string) => void;
};

export const HOUR = 60 * 60 * 1000;

export function userMessage(id: string, createdAt: number, text: string): RawMessage {
  return { id, type: "user", time: { created: createdAt }, text };
}

export function assistantMessage(
  id: string,
  createdAt: number,
  text: string,
  extra: Partial<RawMessage> = {},
): RawMessage {
  return {
    id,
    type: "assistant",
    time: { created: createdAt, completed: createdAt + 500 },
    content: [{ type: "text", text }],
    finish: "stop",
    ...extra,
  };
}

export function makeSession(
  id: string,
  updatedAt: number,
  messages: RawMessage[],
  extra: Partial<RawSession> = {},
): FakeSession {
  return {
    meta: {
      id,
      projectID: "proj_1",
      title: `Session ${id}`,
      time: { created: updatedAt - 60_000, updated: updatedAt },
      directory: "/work/app",
      ...extra,
    },
    messages,
  };
}

export function createHarness(options: {
  options?: unknown;
  now?: number;
  sessions?: FakeSession[];
} = {}): FakeHarness {
  const clock = { now: options.now ?? Date.UTC(2026, 5, 1, 12, 0, 0) };
  const store = new Map<string, string>();
  const shown: FakeHarness["shown"] = [];
  const sessions = new Map<string, FakeSession>();
  for (const session of options.sessions ?? []) sessions.set(session.meta.id ?? "", session);

  const ctx: WelcomeBackContext = {
    directory: "/work/app",
    projectID: "proj_1",
    options: options.options ?? {},
    storage: {
      get: async (key) => store.get(key),
      set: async (key, value) => {
        store.set(key, value);
      },
      remove: async (key) => {
        store.delete(key);
      },
    },
    sessions: {
      list: async (input) => {
        const all = [...sessions.values()]
          .map((session) => session.meta)
          .filter((meta) => Boolean(meta.id))
          .sort((left, right) => (right.time?.updated ?? 0) - (left.time?.updated ?? 0));
        return { data: all.slice(0, input.limit) };
      },
      messages: async (sessionID) => sessions.get(sessionID)?.messages ?? [],
      get: async (sessionID) => sessions.get(sessionID)?.meta ?? { id: sessionID },
    },
    show: async ({ sessionID, text, description, metadata }) => {
      shown.push({
        sessionID,
        text,
        ...(description === undefined ? {} : { description }),
        ...(metadata === undefined ? {} : { metadata }),
      });
    },
    now: () => clock.now,
  };

  return {
    welcomeBack: createWelcomeBack(ctx),
    ctx,
    shown,
    clock,
    advance: (ms) => {
      clock.now += ms;
    },
    seed: (list) => {
      for (const session of list) sessions.set(session.meta.id ?? "", session);
    },
    seedActivity: (at, sessionID) => {
      const payload: Record<string, unknown> = { at };
      if (sessionID) payload.sessionID = sessionID;
      store.set("welcome-back/activity/proj_1", JSON.stringify(payload));
    },
  };
}
