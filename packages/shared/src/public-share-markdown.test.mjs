import { expect, test } from "bun:test";
import { publicSharePlainText } from "./public-share-markdown";

test("plain text sharing keeps whitespace, configuration syntax and fence-like lines", () => {
  for (const language of ["txt", "yaml", "json", "toml", "plaintext", "text", ""]) {
    for (const value of ["", "\n", "  leading\n\n", "url: https://example.test", "```\n", "# Title"]) {
      expect(publicSharePlainText("````" + language + "\n" + value + "\n````")).toBe(value);
    }
  }
  expect(publicSharePlainText("```text\r\nA\r\nB\r\n```\r\n")).toBe("A\r\nB");
  expect(publicSharePlainText("```edgeever-html\n<p>Hi</p>\n```")).toBeNull();
});
