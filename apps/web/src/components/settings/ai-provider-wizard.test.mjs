import { expect, test } from "bun:test";
import {
  nextMainModelId,
  pickCreatedProviderId,
  planModelAdds,
  runSequentialModelTests,
} from "./ai-provider-wizard";

test("pickCreatedProviderId finds the provider absent from the previous id list", () => {
  expect(pickCreatedProviderId(["p1"], { providers: [{ id: "p1" }, { id: "p2" }] })).toBe("p2");
  expect(pickCreatedProviderId(["p1", "p2"], { providers: [{ id: "p1" }, { id: "p2" }] })).toBeNull();
  expect(pickCreatedProviderId([], null)).toBeNull();
  expect(pickCreatedProviderId([], undefined)).toBeNull();
});

test("nextMainModelId follows the selection and falls back to the first checked model", () => {
  expect(nextMainModelId(["a", "b"], "b")).toBe("b");
  expect(nextMainModelId(["a", "b"], "c")).toBe("a");
  expect(nextMainModelId(["a", "b"], null)).toBe("a");
  expect(nextMainModelId([], "a")).toBeNull();
  expect(nextMainModelId([], null)).toBeNull();
});

test("planModelAdds keeps selection order and reuses discovered display names", () => {
  const discovered = [
    { modelId: "glm-5.3-flash", displayName: "GLM Flash" },
    { modelId: "deepseek-v4", displayName: "DeepSeek" },
  ];
  expect(planModelAdds(["deepseek-v4", "custom-id"], discovered)).toEqual([
    { modelId: "deepseek-v4", displayName: "DeepSeek" },
    { modelId: "custom-id" },
  ]);
});

test("runSequentialModelTests reports testing, pass, and fail states in order", async () => {
  const events = [];
  const failures = [];
  await runSequentialModelTests({
    modelIds: ["glm-5.3-flash", "broken-model"],
    runTest: async (modelId) => {
      events.push(`start:${modelId}`);
      if (modelId === "broken-model") throw new Error("HTTP 503: no channel");
    },
    onResult: (modelId, result) => {
      if (result.state === "fail") failures.push(`${modelId}:${result.error instanceof Error ? result.error.message : ""}`);
      else events.push(`${modelId}:${result.state}`);
    },
    isCancelled: () => false,
  });
  expect(events).toEqual([
    "glm-5.3-flash:testing",
    "start:glm-5.3-flash",
    "glm-5.3-flash:pass",
    "broken-model:testing",
    "start:broken-model",
  ]);
  expect(failures).toEqual(["broken-model:HTTP 503: no channel"]);
});

test("runSequentialModelTests stops the queue once cancelled", async () => {
  const events = [];
  let runCount = 0;
  await runSequentialModelTests({
    modelIds: ["a", "b", "c"],
    runTest: async () => {
      runCount += 1;
    },
    onResult: (modelId, result) => {
      events.push([modelId, result.state === "fail" ? "fail" : result.state]);
    },
    isCancelled: () => events.length >= 2,
  });
  expect(events).toEqual([
    ["a", "testing"],
    ["a", "pass"],
  ]);
  expect(runCount).toBe(1);
});
