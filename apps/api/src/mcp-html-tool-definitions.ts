import {
  HTML_DOCUMENT_DEFAULT_HEIGHT,
  HTML_DOCUMENT_MAX_HEIGHT,
  HTML_DOCUMENT_MAX_SOURCE_LENGTH,
  HTML_DOCUMENT_MIN_HEIGHT,
} from "@edgeever/shared";

export const HTML_MCP_TOOL_DEFINITIONS = [
  {
    name: "get_html_note",
    description: "Read an HTML note's complete HTML source, configured preview height, and current revision. Use the returned revision with update_html_note. The source is stored in the note itself and is only rendered inside a restricted sandbox on the Web.",
    inputSchema: {
      type: "object",
      required: ["memoId"],
      additionalProperties: false,
      properties: {
        memoId: { type: "string", minLength: 1 },
      },
    },
  },
  {
    name: "create_html_note",
    description: "Create an HTML note from a complete HTML document, including inline CSS and scripts. Use this for interactive pages, visual demos, or self-contained HTML apps rather than create_memo with Markdown prose. The Web opens it as a sandboxed iframe without same-origin access; its embedded CSP blocks script network requests and external resources while inline scripts and styles still run and can still navigate their own iframe (for example via location or meta refresh), so do not treat it as HTML sanitization. The HTML source is stored directly in the note, with no attachment resources. To edit later, call get_html_note and update_html_note.",
    inputSchema: {
      type: "object",
      required: ["notebookId", "title", "html"],
      additionalProperties: false,
      properties: {
        notebookId: { type: "string", minLength: 1 },
        title: { type: "string", minLength: 1, maxLength: 160 },
        html: { type: "string", minLength: 1, maxLength: HTML_DOCUMENT_MAX_SOURCE_LENGTH, description: "Complete HTML document source, including CSS and scripts." },
        height: { type: "integer", minimum: HTML_DOCUMENT_MIN_HEIGHT, maximum: HTML_DOCUMENT_MAX_HEIGHT, default: HTML_DOCUMENT_DEFAULT_HEIGHT, description: "Preview iframe height in CSS pixels. Defaults to 720." },
        tags: { type: "array", maxItems: 100, items: { type: "string" } },
      },
    },
  },
  {
    name: "update_html_note",
    description: "Replace the complete HTML source of an existing HTML note and/or update its title or preview height. Read get_html_note first and pass its revision as expectedRevision when possible. To update tags, pin state, notebook, or metadata only, use update_memo without contentMarkdown. Ordinary update_memo cannot replace HTML source.",
    inputSchema: {
      type: "object",
      required: ["memoId"],
      additionalProperties: false,
      properties: {
        memoId: { type: "string", minLength: 1 },
        html: { type: "string", minLength: 1, maxLength: HTML_DOCUMENT_MAX_SOURCE_LENGTH, description: "Replacement complete HTML document source." },
        title: { type: "string", minLength: 1, maxLength: 160 },
        height: { type: "integer", minimum: HTML_DOCUMENT_MIN_HEIGHT, maximum: HTML_DOCUMENT_MAX_HEIGHT, description: "Preview iframe height in CSS pixels." },
        expectedRevision: { type: "integer", minimum: 0, description: "Revision returned by get_html_note or a previous update_html_note." },
      },
    },
  },
];
