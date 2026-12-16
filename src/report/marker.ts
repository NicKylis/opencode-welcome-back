export const REPORT_SOURCE = "welcome-back";

export function isReportNotice(metadata: unknown): boolean {
  if (typeof metadata !== "object" || metadata === null) return false;
  return (metadata as Record<string, unknown>).source === REPORT_SOURCE;
}
