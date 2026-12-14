import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG, inactivityMs, parseConfig } from "../src/config.js";
import { evaluateReturn } from "../src/lifecycle.js";
import { HOUR } from "./fake.js";

describe("config", () => {
  test("uses documented defaults", () => {
    expect(parseConfig(undefined)).toEqual(DEFAULT_CONFIG);
    expect(parseConfig({})).toEqual(DEFAULT_CONFIG);
  });

  test("accepts snake_case and nested welcomeBack keys", () => {
    const parsed = parseConfig({
      welcomeBack: { inactivity_hours: 12, max_todos: 3, show_inferred_todos: false },
    });
    expect(parsed.inactivityHours).toBe(12);
    expect(parsed.maxTodos).toBe(3);
    expect(parsed.showInferredTodos).toBe(false);
  });

  test("clamps out-of-range values", () => {
    const parsed = parseConfig({ inactivityHours: -5, maxTodos: 999, sessionsToInspect: 0 });
    expect(parsed.inactivityHours).toBe(0);
    expect(parsed.maxTodos).toBe(20);
    expect(parsed.sessionsToInspect).toBe(1);
  });

  test("ignores invalid types", () => {
    const parsed = parseConfig({ inactivityHours: "nope", enabled: "yes" });
    expect(parsed.inactivityHours).toBe(DEFAULT_CONFIG.inactivityHours);
    expect(parsed.enabled).toBe(true);
  });
});

describe("return detection", () => {
  const base = {
    now: 100 * HOUR,
    thresholdMs: inactivityMs(DEFAULT_CONFIG),
    enabled: true,
    autoShow: true,
  };

  test("first ever run never shows a report", () => {
    expect(evaluateReturn(base)).toEqual({ show: false, reason: "first-run" });
  });

  test("return after 30 minutes stays quiet", () => {
    expect(evaluateReturn({ ...base, lastActivityAt: base.now - 0.5 * HOUR })).toEqual({
      show: false,
      reason: "below-threshold",
    });
  });

  test("return after 10 hours shows one report", () => {
    expect(evaluateReturn({ ...base, lastActivityAt: base.now - 10 * HOUR })).toEqual({
      show: true,
      reason: "show",
    });
  });

  test("disabled plugin never shows", () => {
    expect(
      evaluateReturn({ ...base, enabled: false, lastActivityAt: base.now - 10 * HOUR }),
    ).toEqual({ show: false, reason: "disabled" });
  });

  test("auto show can be turned off while manual stays available", () => {
    expect(
      evaluateReturn({ ...base, autoShow: false, lastActivityAt: base.now - 10 * HOUR }),
    ).toEqual({ show: false, reason: "auto-show-disabled" });
  });

  test("already shown reports are not repeated", () => {
    expect(
      evaluateReturn({
        ...base,
        alreadyShown: true,
        lastActivityAt: base.now - 10 * HOUR,
      }),
    ).toEqual({ show: false, reason: "already-shown" });
  });

  test("future or invalid timestamps do not trigger", () => {
    expect(evaluateReturn({ ...base, lastActivityAt: base.now + HOUR })).toEqual({
      show: false,
      reason: "no-prior-activity",
    });
  });
});
