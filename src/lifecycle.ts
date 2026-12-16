import { parseConfig, inactivityMs, type WelcomeBackConfig } from "./config.js";
import { createHistoryReader, type RawMessage, type RawSession } from "./history/reader.js";
import { summarize } from "./analysis/summarize.js";
import { formatReport } from "./report/format.js";
import { reportFingerprint, shouldShowReport } from "./report/deduplicate.js";
import { REPORT_SOURCE } from "./report/marker.js";
import type { ReportData } from "./history/types.js";
import { createReportState, projectKey, type JsonStore } from "./state/report-state.js";

export type ReturnReason =
  | "disabled"
  | "auto-show-disabled"
  | "first-run"
  | "below-threshold"
  | "already-shown"
  | "no-prior-activity"
  | "show";

export type ReturnDecision = { show: boolean; reason: ReturnReason };

export type ReturnInput = {
  now: number;
  lastActivityAt?: number;
  thresholdMs: number;
  enabled: boolean;
  autoShow: boolean;
  alreadyShown?: boolean;
};

export function evaluateReturn(input: ReturnInput): ReturnDecision {
  if (!input.enabled) return { show: false, reason: "disabled" };
  if (!input.autoShow) return { show: false, reason: "auto-show-disabled" };
  if (input.lastActivityAt === undefined) return { show: false, reason: "first-run" };
  if (input.alreadyShown) return { show: false, reason: "already-shown" };
  if (input.lastActivityAt > input.now) return { show: false, reason: "no-prior-activity" };
  if (input.now - input.lastActivityAt < input.thresholdMs) {
    return { show: false, reason: "below-threshold" };
  }
  return { show: true, reason: "show" };
}

export type SessionSource = {
  list: (input: {
    limit: number;
    order: "desc";
    directory?: string;
    project?: string;
  }) => Promise<{ data: readonly RawSession[] }>;
  messages: (sessionID: string) => Promise<readonly RawMessage[]>;
  get?: (sessionID: string) => Promise<RawSession>;
};

export type ShowInput = {
  sessionID: string;
  text: string;
  description?: string;
  metadata?: Record<string, string>;
};

export type WelcomeBackContext = {
  directory: string;
  projectID?: string;
  options?: unknown;
  storage: JsonStore;
  sessions: SessionSource;
  show: (input: ShowInput) => Promise<void>;
  now?: () => number;
  log?: (message: string) => void;
  onError?: (error: unknown) => void;
};

export type WelcomeBack = {
  config: WelcomeBackConfig;
  handleSessionStart: (input: { sessionID: string; parentID?: string }) => Promise<void>;
  handlePrompt: (input: { sessionID: string }) => Promise<void>;
  handleIdle: (input: { sessionID: string }) => Promise<void>;
  showManualReport: (input: { sessionID: string; detailed?: boolean }) => Promise<void>;
};

export function createWelcomeBack(ctx: WelcomeBackContext): WelcomeBack {
  const config = parseConfig(ctx.options);
  const clock = ctx.now ?? (() => Date.now());
  const project = projectKey(ctx.projectID, ctx.directory);
  const state = createReportState(ctx.storage, project);
  const topLevel = new Set<string>();
  const inFlight = new Set<string>();

  const reader = createHistoryReader(
    {
      listSessions: (input) => ctx.sessions.list(input),
      readMessages: (sessionID) => ctx.sessions.messages(sessionID),
      ...(ctx.sessions.get ? { getSession: (sessionID: string) => ctx.sessions.get!(sessionID) } : {}),
    },
    {
      directory: ctx.directory,
      ...(ctx.projectID ? { projectID: ctx.projectID } : {}),
    },
  );

  const report = async (currentSessionID: string): Promise<ReportData> => {
    const selection = await reader.findPriorSession({
      currentSessionID,
      projectScoped: config.projectScoped,
      directory: ctx.directory,
      sessionsToInspect: config.sessionsToInspect,
      maxLoads: Math.max(config.sessionsToInspect * 3, 8),
      ...(ctx.projectID ? { projectID: ctx.projectID } : {}),
    });
    return summarize({
      session: selection.session,
      scope: selection.scope,
      config,
    });
  };

  const buildSafely = async (currentSessionID: string): Promise<ReportData> => {
    try {
      return await report(currentSessionID);
    } catch (error) {
      ctx.onError?.(error);
      ctx.log?.("welcome-back: history unavailable");
      return summarize({
        session: null,
        scope: "none",
        config,
        notes: ["Previous session history unavailable."],
      });
    }
  };

  const present = async (
    sessionID: string,
    data: ReportData,
    options: { force: boolean; detailed?: boolean },
  ): Promise<boolean> => {
    const now = clock();
    const fingerprint = reportFingerprint(data);
    const shown = await state.getShown(sessionID).catch(() => undefined);
    if (!options.force && shown && !shouldShowReport(shown, fingerprint)) return false;

    const text = formatReport(data, {
      detailed: options.detailed ?? config.detailed,
      maxTodos: config.maxTodos,
      now,
    });
    await ctx.show({
      sessionID,
      text,
      description: "Welcome back",
      metadata: { source: REPORT_SOURCE },
    });
    await state.markShown(sessionID, {
      at: now,
      fingerprint,
      ...(data.priorSession ? { priorSessionID: data.priorSession.id } : {}),
    });
    return true;
  };

  const maybeShow = async (sessionID: string, detailed?: boolean): Promise<void> => {
    if (inFlight.has(sessionID)) return;
    inFlight.add(sessionID);
    try {
      const now = clock();
      const last = await state.getLastActivity();
      const shown = await state.getShown(sessionID).catch(() => undefined);

      const decision = evaluateReturn({
        now,
        ...(last ? { lastActivityAt: last.at } : {}),
        thresholdMs: inactivityMs(config),
        enabled: config.enabled,
        autoShow: config.autoShow,
        alreadyShown: Boolean(shown),
      });

      if (decision.reason === "first-run") {
        await state.setLastActivity({ at: now, sessionID });
        return;
      }
      if (!decision.show) {
        await state.setLastActivity({ at: now, sessionID });
        return;
      }

      const data = await buildSafely(sessionID);
      await present(sessionID, data, {
        force: false,
        ...(detailed === undefined ? {} : { detailed }),
      });
      await state.setLastActivity({ at: now, sessionID });
    } catch (error) {
      ctx.onError?.(error);
    } finally {
      inFlight.delete(sessionID);
    }
  };

  return {
    config,

    handleSessionStart: async ({ sessionID, parentID }) => {
      if (parentID) return;
      topLevel.add(sessionID);
      await maybeShow(sessionID);
    },

    handlePrompt: async ({ sessionID }) => {
      topLevel.add(sessionID);
      const previous = await state.getLastActivity().catch(() => undefined);
      if (previous?.sessionID !== sessionID) {
        await maybeShow(sessionID);
      }
      await state.setLastActivity({ at: clock(), sessionID }).catch(() => undefined);
    },

    handleIdle: async ({ sessionID }) => {
      if (!topLevel.has(sessionID)) return;
      await state.setLastActivity({ at: clock(), sessionID }).catch(() => undefined);
    },

    showManualReport: async ({ sessionID, detailed }) => {
      const data = await buildSafely(sessionID);
      await present(sessionID, data, {
        force: true,
        ...(detailed === undefined ? {} : { detailed }),
      });
    },
  };
}
