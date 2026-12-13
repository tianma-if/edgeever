import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { apiError } from "./http-errors.ts";

describe("API error responses", () => {
  test("serializes structured error details", async () => {
    const app = new Hono();
    app.get("/", (context) => apiError(context, "resource_in_use", "In use", 409, {
      resourceId: "res-1",
      memoReferenceCount: 1,
      memoReferences: [{ id: "memo-1", title: "Note", notebookId: "notebook-1" }],
    }));

    const response = await app.request("/");
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: {
        code: "resource_in_use",
        message: "In use",
        details: {
          resourceId: "res-1",
          memoReferenceCount: 1,
          memoReferences: [{ id: "memo-1", title: "Note", notebookId: "notebook-1" }],
        },
      },
    });
  });
});
