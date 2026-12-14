const TOKEN_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(?:sk|rk)-[A-Za-z0-9_-]{12,}/g,
  /\b(?:ghp|gho|ghs|ghu|github_pat)_[A-Za-z0-9_]{10,}/g,
  /\b(?:AKIA|ASIA|AGPA|AIDA|AROA)[A-Z0-9]{12,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g,
  /\b[a-f0-9]{40,}\b/gi,
];

const BEARER = /\b(bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const ASSIGNMENT =
  /\b([A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)[A-Z0-9_]*)\s*[:=]\s*("[^"]*"|'[^']*'|\S+)/g;
const URL_CREDENTIALS = /\b([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi;
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

const REDACTED = "[redacted]";

export function redact(input: string): string {
  let output = input;
  for (const pattern of TOKEN_PATTERNS) output = output.replace(pattern, REDACTED);
  output = output.replace(BEARER, `$1 ${REDACTED}`);
  output = output.replace(ASSIGNMENT, `$1=${REDACTED}`);
  output = output.replace(URL_CREDENTIALS, `$1${REDACTED}@`);
  output = output.replace(EMAIL, "[redacted-email]");
  return output;
}

export function collapseWhitespace(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

export function truncate(input: string, maxLength: number): string {
  const text = collapseWhitespace(input);
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, Math.max(0, maxLength - 1));
  const boundary = cut.lastIndexOf(" ");
  const head = boundary > maxLength * 0.6 ? cut.slice(0, boundary) : cut;
  return `${head.trimEnd()}…`;
}

export function sanitize(input: string, maxLength: number): string {
  return truncate(redact(input), maxLength);
}
