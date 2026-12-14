import type { ReportData } from "../history/types.js";

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

function fnv1a(input: string): string {
  let hash = FNV_OFFSET;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function reportFingerprint(data: ReportData): string {
  const payload = [
    data.priorSession?.id ?? "none",
    data.priorSession?.lastActiveAt ?? 0,
    data.status.status,
    data.lastRequest?.text ?? "",
    data.todos.map((todo) => todo.text).join("|"),
    data.suggestedNextStep,
  ].join("\u0000");
  return fnv1a(payload);
}

export type ShownRecord = {
  fingerprint: string;
  at: number;
  priorSessionID?: string;
};

export function shouldShowReport(
  record: ShownRecord | undefined,
  fingerprint: string,
): boolean {
  if (!record) return true;
  return record.fingerprint !== fingerprint;
}
