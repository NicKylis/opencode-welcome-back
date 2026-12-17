import { describe, expect, test } from "bun:test";
import {
  hasMeaningfulUserActivity,
  lastActivityAt,
  lastUserMessage,
  selectPriorSession,
} from "../src/history/selector.js";
import type { NormalizedSession } from "../src/history/types.js";
import { createHistoryReader } from "../src/history/reader.js";
import { HOUR, assistantMessage, makeSession, userMessage } from "./fake.js";

function normalized(
  id: string,
  updatedAt: number,
  messages: Array<{ role: "user" | "assistant" | "synthetic"; text: string; at: number }>,
  extra: Partial<NormalizedSession> = {},
): NormalizedSession {
  return {
    id,
    projectID: "proj_1",
    directory: "/work/app",
    createdAt: updatedAt - 60_000,
    updatedAt,
    messages: messages.map((message, index) => ({
      id: `${id}-m${index}`,
      role: message.role,
      createdAt: message.at,
      text: message.text,
      ...(message.role === "synthetic" ? { synthetic: true } : {}),
    })),
    ...extra,
  };
}

describe("session selection", () => {
  test("prefers the latest meaningful session in the project", () => {
    const sessions = [
      normalized("current", 100 * HOUR, []),
      normalized("other-project", 99 * HOUR, [{ role: "user", text: "Elsewhere", at: 99 * HOUR }], {
        projectID: "proj_2",
      }),
      normalized("latest", 98 * HOUR, [{ role: "user", text: "Add pagination", at: 98 * HOUR }]),
      normalized("older", 50 * HOUR, [{ role: "user", text: "Old work", at: 50 * HOUR }]),
    ];

    const result = selectPriorSession(sessions, {
      currentSessionID: "current",
      projectScoped: true,
      projectID: "proj_1",
      directory: "/work/app",
      sessionsToInspect: 3,
    });

    expect(result.scope).toBe("project");
    expect(result.session?.id).toBe("latest");
  });

  test("excludes the current session", () => {
    const sessions = [
      normalized("current", 100 * HOUR, [{ role: "user", text: "Working now", at: 100 * HOUR }]),
    ];
    const result = selectPriorSession(sessions, {
      currentSessionID: "current",
      projectScoped: false,
      sessionsToInspect: 3,
    });
    expect(result.session).toBeNull();
    expect(result.scope).toBe("none");
  });

  test("ignores sessions without real user prompts", () => {
    const sessions = [
      normalized("synthetic-only", 100 * HOUR, [
        { role: "synthetic", text: "Deployment completed", at: 100 * HOUR },
      ]),
      normalized("empty", 99 * HOUR, []),
      normalized("real", 90 * HOUR, [{ role: "user", text: "Fix the build", at: 90 * HOUR }]),
    ];
    expect(hasMeaningfulUserActivity(sessions[0]!)).toBe(false);
    const result = selectPriorSession(sessions, {
      projectScoped: false,
      sessionsToInspect: 3,
    });
    expect(result.session?.id).toBe("real");
  });

  test("falls back to global scope when project identity is unknown", () => {
    const sessions = [
      normalized("a", 100 * HOUR, [{ role: "user", text: "Project A work", at: 100 * HOUR }], {
        projectID: "proj_9",
      }),
    ];
    const result = selectPriorSession(sessions, {
      projectScoped: true,
      sessionsToInspect: 3,
    });
    expect(result.scope).toBe("global");
    expect(result.session?.id).toBe("a");
  });

  test("ignores sessions whose only input is the welcome-back command", () => {
    const sessions = [
      normalized("command-session", 100 * HOUR, [
        { role: "user", text: "/welcome-back", at: 100 * HOUR },
      ]),
      normalized("real", 90 * HOUR, [{ role: "user", text: "Fix the build", at: 90 * HOUR }]),
    ];

    expect(hasMeaningfulUserActivity(sessions[0]!)).toBe(false);
    const result = selectPriorSession(sessions, {
      projectScoped: false,
      sessionsToInspect: 3,
    });
    expect(result.session?.id).toBe("real");
  });

  test("keeps real work and reports it as the last request when a command follows", () => {
    const session = normalized("mixed", 100 * HOUR, [
      { role: "user", text: "Fix the build", at: 90 * HOUR },
      { role: "user", text: "/welcome-back detailed", at: 100 * HOUR },
    ]);

    expect(hasMeaningfulUserActivity(session)).toBe(true);
    expect(lastUserMessage(session)?.text).toBe("Fix the build");
  });

  test("respects the sessionsToInspect window", () => {
    const sessions = [
      normalized("newest", 100 * HOUR, [{ role: "user", text: "Newest", at: 100 * HOUR }]),
      normalized("second", 90 * HOUR, [{ role: "user", text: "Second", at: 90 * HOUR }]),
    ];
    const result = selectPriorSession(sessions, {
      projectScoped: false,
      sessionsToInspect: 1,
    });
    expect(result.session?.id).toBe("newest");
  });

  test("last activity prefers the newest message timestamp", () => {
    const session = normalized("s", 10, [
      { role: "user", text: "First", at: 5 },
      { role: "assistant", text: "Done", at: 9 },
    ]);
    expect(lastActivityAt(session)).toBe(10);
    expect(lastUserMessage(session)?.text).toBe("First");
  });
});

describe("history reader", () => {
  const sessions = [
    makeSession("newest-empty", 100 * HOUR, []),
    makeSession("latest-meaningful", 99 * HOUR, [
      userMessage("u1", 99 * HOUR - 1000, "Add pagination to the projects endpoint"),
      assistantMessage("a1", 99 * HOUR - 500, "Pagination implemented, tests were not run."),
    ]),
  ];

  test("skips the newest empty session", async () => {
    const reader = createHistoryReader(
      {
        listSessions: async ({ limit }) => ({ data: sessions.map((s) => s.meta).slice(0, limit) }),
        readMessages: async (id) => sessions.find((s) => s.meta.id === id)?.messages ?? [],
      },
      { directory: "/work/app", projectID: "proj_1" },
    );

    const result = await reader.findPriorSession({
      currentSessionID: "current",
      projectScoped: true,
      projectID: "proj_1",
      directory: "/work/app",
      sessionsToInspect: 3,
    });

    expect(result.session?.id).toBe("latest-meaningful");
    expect(result.session?.messages).toHaveLength(2);
  });

  test("skips a newest session that only invoked the welcome-back command", async () => {
    const commandSession = makeSession("command-session", 110 * HOUR, [
      userMessage("u0", 110 * HOUR, "/welcome-back"),
    ]);
    const reader = createHistoryReader(
      {
        listSessions: async () => ({
          data: [commandSession.meta, ...sessions.map((s) => s.meta)],
        }),
        readMessages: async (id) =>
          [commandSession, ...sessions].find((s) => s.meta.id === id)?.messages ?? [],
      },
      { directory: "/work/app", projectID: "proj_1" },
    );

    const result = await reader.findPriorSession({
      currentSessionID: "current",
      projectScoped: true,
      projectID: "proj_1",
      directory: "/work/app",
      sessionsToInspect: 3,
    });

    expect(result.session?.id).toBe("latest-meaningful");
  });

  test("preserves multiple projects apart", async () => {
    const other = makeSession(
      "other-project",
      120 * HOUR,
      [userMessage("u9", 120 * HOUR, "Unrelated project work")],
      { projectID: "proj_2", directory: "/work/other", title: "Other" },
    );
    const reader = createHistoryReader(
      {
        listSessions: async () => ({ data: [other.meta, ...sessions.map((s) => s.meta)] }),
        readMessages: async (id) =>
          [other, ...sessions].find((s) => s.meta.id === id)?.messages ?? [],
      },
      { directory: "/work/app", projectID: "proj_1" },
    );

    const result = await reader.findPriorSession({
      currentSessionID: "current",
      projectScoped: true,
      projectID: "proj_1",
      directory: "/work/app",
      sessionsToInspect: 3,
    });

    expect(result.session?.id).toBe("latest-meaningful");
    expect(result.scope).toBe("project");
  });
});
