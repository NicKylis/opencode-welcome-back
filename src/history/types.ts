export type MessageRole = "user" | "assistant" | "system" | "synthetic";

export type TodoConfidence = "explicit" | "likely";

export type TodoKind = "todo" | "follow-up" | "question" | "blocker";

export type TodoSource = "user" | "agent";

export type TodoItem = {
  text: string;
  confidence: TodoConfidence;
  kind: TodoKind;
  source: TodoSource;
  evidence: string;
  messageID?: string;
  createdAt?: number;
};

export type NormalizedMessage = {
  id: string;
  role: MessageRole;
  createdAt: number;
  text: string;
  finish?: string;
  error?: string;
  /** True when a plugin injected the message, so it is never treated as a user request. */
  synthetic?: boolean;
};

export type NormalizedSession = {
  id: string;
  projectID?: string;
  directory?: string;
  parentID?: string;
  title?: string;
  createdAt: number;
  updatedAt: number;
  messages: NormalizedMessage[];
};

export type ReturnScope = "project" | "global" | "none";

export type TaskStatus =
  | "completed"
  | "partially_completed"
  | "blocked"
  | "in_progress"
  | "unknown";

export type StatusResult = {
  status: TaskStatus;
  evidence?: string;
};

export type PriorSessionSummary = {
  id: string;
  title?: string;
  scope: ReturnScope;
  lastActiveAt: number;
};

export type ReportData = {
  priorSession: PriorSessionSummary | null;
  lastRequest: { text: string } | null;
  status: StatusResult;
  todos: TodoItem[];
  suggestedNextStep: string;
  notes: string[];
};
