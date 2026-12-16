import { describe, expect, test } from "bun:test";
import { plainReport, plainText } from "../src/report/plain.js";

describe("plain text rendering", () => {
  test("strips bold, italics and inline code markers", () => {
    const markdown = [
      "**Welcome back**",
      "",
      "- **Last request:** `commit and push this`",
      "_Nothing has been executed._",
    ].join("\n");
    expect(plainText(markdown)).toBe(
      ["Welcome back", "", "- Last request: commit and push this", "Nothing has been executed."].join("\n"),
    );
  });

  test("keeps snake_case identifiers intact", () => {
    expect(plainText("- last_user_message and prior_session")).toBe("- last_user_message and prior_session");
  });

  test("drops blockquote markers and trims surrounding blank lines", () => {
    expect(plainText("> Display-only\n\nbody\n")).toBe("Display-only\n\nbody");
  });

  test("removes unbalanced backticks left by truncated code spans", () => {
    expect(plainText("- Uncommitted: `M index.md`, `?? _(likely)_")).toBe("- Uncommitted: M index.md, ?? (likely)");
  });

  test("drops the heading that the dialog title already shows", () => {
    expect(plainReport("**Welcome back**\n\n- **Last active:** Today")).toBe("- Last active: Today");
  });
});
