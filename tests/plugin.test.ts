import { describe, expect, test } from "bun:test";
import {
  HOUR,
  assistantMessage,
  createHarness,
  makeSession,
  userMessage,
} from "./fake.js";

const NOW = Date.UTC(2026, 5, 1, 12, 0, 0);

function priorWork() {
  return makeSession("ses_prev", NOW - 10 * HOUR, [
    userMessage(
      "u1",
      NOW - 10 * HOUR - 5000,
      "Add pagination to the projects endpoint. Remind me to run the endpoint tests.",
    ),
    assistantMessage(
      "a1",
      NOW - 10 * HOUR,
      "Pagination is implemented, but the endpoint tests were not run.",
    ),
  ]);
}

describe("welcome-back lifecycle", () => {
  test("first ever session records a baseline and stays quiet", async () => {
    const harness = createHarness({ now: NOW, sessions: [priorWork()] });
    await harness.welcomeBack.handleSessionStart({ sessionID: "ses_new" });
    expect(harness.shown).toHaveLength(0);
  });

  test("return after a long gap shows exactly one report", async () => {
    const harness = createHarness({ now: NOW, sessions: [priorWork()] });
    harness.seedActivity(NOW - 10 * HOUR, "ses_prev");
    harness.advance(10 * HOUR);

    await harness.welcomeBack.handleSessionStart({ sessionID: "ses_new" });
    expect(harness.shown).toHaveLength(1);
    expect(harness.shown[0]?.sessionID).toBe("ses_new");
    expect(harness.shown[0]?.text).toContain("**Last request:**");
    expect(harness.shown[0]?.text).toContain("Add pagination to the projects endpoint.");
  });

  test("a report is never repeated within the same session", async () => {
    const harness = createHarness({ now: NOW, sessions: [priorWork()] });
    harness.seedActivity(NOW - 10 * HOUR, "ses_prev");
    harness.advance(10 * HOUR);

    await harness.welcomeBack.handleSessionStart({ sessionID: "ses_new" });
    expect(harness.shown).toHaveLength(1);

    await harness.welcomeBack.handlePrompt({ sessionID: "ses_new" });
    await harness.welcomeBack.handleIdle({ sessionID: "ses_new" });
    await harness.welcomeBack.handlePrompt({ sessionID: "ses_new" });
    expect(harness.shown).toHaveLength(1);
  });

  test("short gaps stay quiet by default", async () => {
    const harness = createHarness({ now: NOW, sessions: [priorWork()] });
    harness.seedActivity(NOW - 0.5 * HOUR, "ses_prev");
    await harness.welcomeBack.handleSessionStart({ sessionID: "ses_new" });
    expect(harness.shown).toHaveLength(0);
  });

  test("the threshold is configurable and can be disabled", async () => {
    const custom = createHarness({
      now: NOW,
      options: { inactivityHours: 1 },
      sessions: [priorWork()],
    });
    custom.seedActivity(NOW, "ses_prev");
    custom.advance(2 * HOUR);
    await custom.welcomeBack.handleSessionStart({ sessionID: "ses_a" });
    expect(custom.shown).toHaveLength(1);

    const disabled = createHarness({
      now: NOW,
      options: { enabled: false },
      sessions: [priorWork()],
    });
    disabled.seedActivity(NOW - 10 * HOUR, "ses_prev");
    disabled.advance(10 * HOUR);
    await disabled.welcomeBack.handleSessionStart({ sessionID: "ses_b" });
    expect(disabled.shown).toHaveLength(0);
  });

  test("auto show can be disabled while manual requests still work", async () => {
    const harness = createHarness({
      now: NOW,
      options: { autoShow: false },
      sessions: [priorWork()],
    });
    harness.seedActivity(NOW - 10 * HOUR, "ses_prev");
    harness.advance(10 * HOUR);
    await harness.welcomeBack.handleSessionStart({ sessionID: "ses_new" });
    expect(harness.shown).toHaveLength(0);

    await harness.welcomeBack.showManualReport({ sessionID: "ses_new" });
    expect(harness.shown).toHaveLength(1);
  });

  test("manual reports can be requested twice on demand", async () => {
    const harness = createHarness({ now: NOW, sessions: [priorWork()] });
    await harness.welcomeBack.showManualReport({ sessionID: "ses_new" });
    await harness.welcomeBack.showManualReport({ sessionID: "ses_new", detailed: true });
    expect(harness.shown).toHaveLength(2);
    expect(harness.shown[1]?.text).toContain("**Previous session:**");
  });

  test("every report carries the welcome-back display marker", async () => {
    const harness = createHarness({ now: NOW, sessions: [priorWork()] });
    await harness.welcomeBack.showManualReport({ sessionID: "ses_new" });

    harness.seedActivity(NOW - 10 * HOUR, "ses_prev");
    harness.advance(10 * HOUR);
    await harness.welcomeBack.handleSessionStart({ sessionID: "ses_auto" });

    expect(harness.shown).toHaveLength(2);
    for (const item of harness.shown) {
      expect(item.metadata).toEqual({ source: "welcome-back" });
      expect(item.text.startsWith(">")).toBe(false);
    }
  });

  test("child sessions never trigger a report", async () => {
    const harness = createHarness({ now: NOW, sessions: [priorWork()] });
    harness.seedActivity(NOW - 10 * HOUR, "ses_prev");
    harness.advance(10 * HOUR);
    await harness.welcomeBack.handleSessionStart({ sessionID: "ses_child", parentID: "ses_parent" });
    expect(harness.shown).toHaveLength(0);
  });

  test("unavailable history fails safely without fabricated context", async () => {
    const harness = createHarness({ now: NOW, sessions: [priorWork()] });
    harness.ctx.sessions.list = async () => {
      throw new Error("history api unavailable");
    };
    harness.seedActivity(NOW - 10 * HOUR, "ses_prev");
    harness.advance(10 * HOUR);
    await harness.welcomeBack.handleSessionStart({ sessionID: "ses_new" });
    expect(harness.shown).toHaveLength(1);
    expect(harness.shown[0]?.text).toContain("No previous session history was found");
    expect(harness.shown[0]?.text).not.toContain("Run the endpoint tests");
  });

  test("project isolation keeps other projects out of the report", async () => {
    const other = makeSession(
      "ses_other",
      30 * HOUR,
      [userMessage("u9", 30 * HOUR, "Deploy the marketing site")],
      { projectID: "proj_2", directory: "/work/other" },
    );
    const harness = createHarness({ now: NOW, sessions: [other, priorWork()] });
    harness.seedActivity(NOW - 10 * HOUR, "ses_prev");
    harness.advance(10 * HOUR);
    await harness.welcomeBack.handleSessionStart({ sessionID: "ses_new" });
    expect(harness.shown[0]?.text).toContain("Add pagination");
    expect(harness.shown[0]?.text).not.toContain("marketing site");
  });

  test("a session with no user prompt falls back to the latest meaningful one", async () => {
    const empty = makeSession("ses_empty", NOW - 9 * HOUR, []);
    const harness = createHarness({ now: NOW, sessions: [empty, priorWork()] });
    harness.seedActivity(NOW - 10 * HOUR, "ses_prev");
    harness.advance(10 * HOUR);
    await harness.welcomeBack.handleSessionStart({ sessionID: "ses_new" });
    expect(harness.shown[0]?.text).toContain("Add pagination");
  });

  test("previous work reported as completed is not listed as pending", async () => {
    const completed = makeSession("ses_done", NOW - 10 * HOUR, [
      userMessage("u1", NOW - 10 * HOUR - 5000, "Implement the health endpoint"),
      assistantMessage(
        "a1",
        NOW - 10 * HOUR,
        "The health endpoint is implemented and all tests pass.",
      ),
    ]);
    const harness = createHarness({ now: NOW, sessions: [completed] });
    harness.seedActivity(NOW - 10 * HOUR, "ses_done");
    harness.advance(10 * HOUR);
    await harness.welcomeBack.handleSessionStart({ sessionID: "ses_new" });
    expect(harness.shown[0]?.text).toContain("Completed");
    expect(harness.shown[0]?.text).toContain("No clear pending TODOs found.");
  });
});
