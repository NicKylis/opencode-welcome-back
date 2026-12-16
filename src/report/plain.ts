const BOLD = /\*\*(.+?)\*\*/g;
const ITALIC = /(^|[\s(])_([^_\n]+)_(?=$|[\s.,;:!?)])/g;
const CODE = /`([^`]+)`/g;
const STRAY_BACKTICK = /`/g;
const QUOTE = /^>\s?/;
const HEADING = /^Welcome back\n+/;

export function plainText(markdown: string): string {
  return markdown
    .split("\n")
    .map((line) =>
      line
        .replace(QUOTE, "")
        .replace(BOLD, "$1")
        .replace(ITALIC, "$1$2")
        .replace(CODE, "$1")
        .replace(STRAY_BACKTICK, "")
        .trimEnd(),
    )
    .join("\n")
    .trim();
}

export function plainReport(markdown: string): string {
  return plainText(markdown).replace(HEADING, "");
}
