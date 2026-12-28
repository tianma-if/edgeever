import { describe, expect, test } from "bun:test";
import { ApiRequestError } from "./api";
import { guardedPollInterval } from "./poll-guard";

describe("guardedPollInterval", () => {
  test("returns interval when visible and healthy", () => {
    expect(guardedPollInterval(15_000, null, { hidden: false })).toBe(15_000);
    expect(guardedPollInterval(15_000, new ApiRequestError("Temporary", 503), { hidden: false })).toBe(15_000);
  });

  test("pauses when page is hidden", () => {
    expect(guardedPollInterval(15_000, null, { hidden: true })).toBe(false);
  });

  test("stops on auth, suspended, forbidden, deleted, and rate-limited statuses", () => {
    for (const status of [401, 402, 403, 410, 429]) {
      expect(guardedPollInterval(15_000, new ApiRequestError("Stopped", status), { hidden: false })).toBe(false);
    }
  });
});
