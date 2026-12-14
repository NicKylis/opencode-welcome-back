export type WelcomeBackConfig = {
  enabled: boolean;
  autoShow: boolean;
  inactivityHours: number;
  projectScoped: boolean;
  sessionsToInspect: number;
  maxTodos: number;
  showInferredTodos: boolean;
  detailed: boolean;
  historyLimit: number;
};

export const DEFAULT_CONFIG: WelcomeBackConfig = {
  enabled: true,
  autoShow: true,
  inactivityHours: 8,
  projectScoped: true,
  sessionsToInspect: 3,
  maxTodos: 5,
  showInferredTodos: true,
  detailed: false,
  historyLimit: 20,
};

const LIMITS = {
  inactivityHours: [0, 24 * 30] as const,
  sessionsToInspect: [1, 20] as const,
  maxTodos: [0, 20] as const,
  historyLimit: [1, 100] as const,
};

function pickBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function pickInt(value: unknown, fallback: number, range: readonly [number, number]): number {
  const parsed = typeof value === "string" ? Number(value) : value;
  if (typeof parsed !== "number" || !Number.isFinite(parsed)) return fallback;
  const [min, max] = range;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function read(source: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (source[key] !== undefined) return source[key];
  }
  return undefined;
}

export function parseConfig(raw: unknown): WelcomeBackConfig {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const nested =
    source.welcomeBack && typeof source.welcomeBack === "object"
      ? (source.welcomeBack as Record<string, unknown>)
      : source;

  return {
    enabled: pickBoolean(read(nested, ["enabled"]), DEFAULT_CONFIG.enabled),
    autoShow: pickBoolean(read(nested, ["autoShow", "auto_show"]), DEFAULT_CONFIG.autoShow),
    inactivityHours: pickInt(
      read(nested, ["inactivityHours", "inactivity_hours"]),
      DEFAULT_CONFIG.inactivityHours,
      LIMITS.inactivityHours,
    ),
    projectScoped: pickBoolean(
      read(nested, ["projectScoped", "project_scoped"]),
      DEFAULT_CONFIG.projectScoped,
    ),
    sessionsToInspect: pickInt(
      read(nested, ["sessionsToInspect", "sessions_to_inspect"]),
      DEFAULT_CONFIG.sessionsToInspect,
      LIMITS.sessionsToInspect,
    ),
    maxTodos: pickInt(read(nested, ["maxTodos", "max_todos"]), DEFAULT_CONFIG.maxTodos, LIMITS.maxTodos),
    showInferredTodos: pickBoolean(
      read(nested, ["showInferredTodos", "show_inferred_todos"]),
      DEFAULT_CONFIG.showInferredTodos,
    ),
    detailed: pickBoolean(read(nested, ["detailed"]), DEFAULT_CONFIG.detailed),
    historyLimit: pickInt(
      read(nested, ["historyLimit", "history_limit"]),
      DEFAULT_CONFIG.historyLimit,
      LIMITS.historyLimit,
    ),
  };
}

export function inactivityMs(config: WelcomeBackConfig): number {
  return config.inactivityHours * 60 * 60 * 1000;
}
