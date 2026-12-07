import { describe, expect, test } from "bun:test";
import { bestEffort } from "./auth-service.ts";

describe("bestEffort", () => {
  test("runs the bookkeeping write", async () => {
    let calls = 0;
    await bestEffort("probe", async () => {
      calls += 1;
    });
    expect(calls).toBe(1);
  });

  test("swallows a rejected write instead of failing the request", async () => {
    // A D1 daily row-write limit rejection used to surface as a 500 on
    // read-only calls, because the touch was awaited unguarded.
    await expect(
      bestEffort("probe", async () => {
        throw new Error("D1_ERROR: Your account has exceeded D1's free tier daily row write limit.");
      }),
    ).resolves.toBeUndefined();
  });
});
