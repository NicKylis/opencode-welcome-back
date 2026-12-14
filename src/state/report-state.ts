import type { ShownRecord } from "../report/deduplicate.js";

export type JsonStore = {
  get: (key: string) => Promise<unknown>;
  set: (key: string, value: string) => Promise<void>;
  remove: (key: string) => Promise<void>;
};

export type ActivityRecord = {
  at: number;
  sessionID?: string;
};

const NAMESPACE = "welcome-back";

export function projectKey(projectID?: string, directory?: string): string {
  const identity = projectID?.trim() || directory?.replace(/\/+$/, "") || "global";
  return identity.replace(/[^A-Za-z0-9._:/-]/g, "_");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function decode(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return isRecord(parsed) ? parsed : undefined;
    } catch {
      return undefined;
    }
  }
  return isRecord(value) ? value : undefined;
}

export function parseActivity(value: unknown): ActivityRecord | undefined {
  const record = decode(value);
  if (!record) return undefined;
  const at = record.at;
  if (typeof at !== "number" || !Number.isFinite(at) || at <= 0) return undefined;
  const activity: ActivityRecord = { at };
  if (typeof record.sessionID === "string") activity.sessionID = record.sessionID;
  return activity;
}

export function parseShown(value: unknown): ShownRecord | undefined {
  const record = decode(value);
  if (!record) return undefined;
  const at = record.at;
  const fingerprint = record.fingerprint;
  if (typeof fingerprint !== "string" || fingerprint.length === 0) return undefined;
  if (typeof at !== "number" || !Number.isFinite(at) || at <= 0) return undefined;
  const shown: ShownRecord = { at, fingerprint };
  if (typeof record.priorSessionID === "string") shown.priorSessionID = record.priorSessionID;
  return shown;
}

export type ReportState = {
  getLastActivity: () => Promise<ActivityRecord | undefined>;
  setLastActivity: (record: ActivityRecord) => Promise<void>;
  getShown: (sessionID: string) => Promise<ShownRecord | undefined>;
  markShown: (sessionID: string, record: ShownRecord) => Promise<void>;
};

export function createReportState(store: JsonStore, key: string): ReportState {
  const activityKey = `${NAMESPACE}/activity/${key}`;
  const shownKey = (sessionID: string) => `${NAMESPACE}/shown/${sessionID}`;

  return {
    getLastActivity: async () => parseActivity(await store.get(activityKey)),
    setLastActivity: async (record) => {
      const payload: Record<string, unknown> = { at: record.at };
      if (record.sessionID !== undefined) payload.sessionID = record.sessionID;
      await store.set(activityKey, JSON.stringify(payload));
    },
    getShown: async (sessionID) => parseShown(await store.get(shownKey(sessionID))),
    markShown: async (sessionID, record) => {
      const payload: Record<string, unknown> = {
        at: record.at,
        fingerprint: record.fingerprint,
      };
      if (record.priorSessionID !== undefined) payload.priorSessionID = record.priorSessionID;
      await store.set(shownKey(sessionID), JSON.stringify(payload));
    },
  };
}
