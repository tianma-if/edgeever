import { describe, expect, test } from "bun:test";
import { createResourceErrorReporter } from "./resource-error-reporter.mjs";

describe("resource error reporter", () => {
  test("reports the first failure for a resource and message", () => {
    const reported = [];
    const report = createResourceErrorReporter((resourceId, error) => reported.push([resourceId, error.message]));
    report("res_1", new Error("timeout"));
    expect(reported).toEqual([["res_1", "timeout"]]);
  });

  test("suppresses repeats of the same failure within the window", () => {
    const reported = [];
    const report = createResourceErrorReporter((resourceId, error) => reported.push([resourceId, error.message]), { windowMs: 1000 });
    report("res_1", new Error("timeout"));
    report("res_1", new Error("timeout"));
    report("res_1", new Error("timeout"));
    expect(reported).toHaveLength(1);
  });

  test("reports again after the window elapses", () => {
    let now = 0;
    const reported = [];
    const report = createResourceErrorReporter((resourceId, error) => reported.push([resourceId, error.message]), {
      windowMs: 1000,
      now: () => now,
    });
    report("res_1", new Error("timeout"));
    now = 999;
    report("res_1", new Error("timeout"));
    expect(reported).toHaveLength(1);
    now = 1000;
    report("res_1", new Error("timeout"));
    expect(reported).toHaveLength(2);
  });

  test("different resources and different messages are reported independently", () => {
    const reported = [];
    const report = createResourceErrorReporter((resourceId, error) => reported.push([resourceId, error.message]));
    report("res_1", new Error("timeout"));
    report("res_2", new Error("timeout"));
    report("res_1", new Error("checksum mismatch"));
    expect(reported).toEqual([
      ["res_1", "timeout"],
      ["res_2", "timeout"],
      ["res_1", "checksum mismatch"],
    ]);
  });

  test("a success clears the last report so the next failure is reported again", () => {
    const reported = [];
    const report = createResourceErrorReporter((resourceId, error) => reported.push([resourceId, error.message]));
    report("res_1", new Error("timeout"));
    report("res_1", new Error("timeout"));
    report.success("res_1");
    report("res_1", new Error("timeout"));
    expect(reported).toHaveLength(2);
  });
});
