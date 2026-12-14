import type { RawContentPart, RawMessage, RawSession } from "./reader.js";

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

function stringAt(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key];
  return typeof value === "string" ? value : undefined;
}

function numberAt(source: Record<string, unknown>, key: string): number | undefined {
  const value = source[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function times(value: unknown): { created?: number; updated?: number } | undefined {
  const source = record(value);
  if (!source) return undefined;
  const created = numberAt(source, "created");
  const updated = numberAt(source, "updated");
  if (created === undefined && updated === undefined) return undefined;
  return { ...(created === undefined ? {} : { created }), ...(updated === undefined ? {} : { updated }) };
}

export function coerceSession(value: unknown): RawSession | null {
  const source = record(value);
  if (!source) return null;
  const id = stringAt(source, "id");
  if (!id) return null;

  const session: RawSession = { id };
  const projectID = stringAt(source, "projectID");
  if (projectID) session.projectID = projectID;
  const parentID = stringAt(source, "parentID");
  if (parentID) session.parentID = parentID;
  const title = stringAt(source, "title");
  if (title) session.title = title;
  const time = times(source.time);
  if (time) session.time = time;

  const location = record(source.location);
  const directory = stringAt(source, "directory") ?? (location ? stringAt(location, "directory") : undefined);
  if (directory) session.directory = directory;
  return session;
}

function coerceContentParts(value: unknown): RawContentPart[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const parts: RawContentPart[] = [];
  for (const entry of value) {
    const source = record(entry);
    if (!source) continue;
    const part: RawContentPart = {};
    const type = stringAt(source, "type");
    if (type) part.type = type;
    const text = stringAt(source, "text");
    if (text !== undefined) part.text = text;
    const state = record(source.state);
    if (state) {
      const status = stringAt(state, "status");
      const error = record(state.error);
      const message = error ? stringAt(error, "message") : undefined;
      part.state = {
        ...(status ? { status } : {}),
        ...(message ? { error: { message } } : {}),
      };
    }
    parts.push(part);
  }
  return parts;
}

function coerceError(value: unknown): RawMessage["error"] | undefined {
  if (typeof value === "string") return value;
  const source = record(value);
  if (!source) return undefined;
  const message = stringAt(source, "message");
  return message ? { message } : undefined;
}

export function coerceMessage(value: unknown): RawMessage | null {
  const source = record(value);
  if (!source) return null;
  const id = stringAt(source, "id");
  if (!id) return null;

  const message: RawMessage = { id };
  const type = stringAt(source, "type");
  if (type) message.type = type;
  const time = times(source.time);
  if (time) message.time = time;
  const text = stringAt(source, "text");
  if (text !== undefined) message.text = text;
  const content = coerceContentParts(source.content);
  if (content) message.content = content;
  const finish = stringAt(source, "finish");
  if (finish) message.finish = finish;
  const error = coerceError(source.error);
  if (error) message.error = error;
  const description = stringAt(source, "description");
  if (description) message.description = description;
  return message;
}

export function coerceMessages(values: readonly unknown[]): RawMessage[] {
  const messages: RawMessage[] = [];
  for (const value of values) {
    const message = coerceMessage(value);
    if (message) messages.push(message);
  }
  return messages;
}
