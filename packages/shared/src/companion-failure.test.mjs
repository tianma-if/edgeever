import { expect, test } from "bun:test";
import { companionFailureDiagnostics } from "./companion.ts";

test("diagnostics expose fixed categories, valid HTTP status, and only redacted gateway messages", () => {
  const error = Object.assign(new Error("secret request and response"), {
    statusCode: 404,
    responseBody: '{"error":{"message":"denied (Bearer sk-live-abc123)"}}',
    requestBodyValues: { prompt: "private note" },
    url: "https://provider.example?key=secret",
  });
  expect(companionFailureDiagnostics(error)).toEqual({
    reason: "http", status: 404, gatewayMessage: "denied (Bearer [redacted])",
  });
  expect(companionFailureDiagnostics(new Error("provider-secret"))).toBeUndefined();
  for (const status of [200, 400.5, 600, NaN, "401"]) {
    expect(companionFailureDiagnostics({ status })).toBeUndefined();
  }
});

test("distinguishes stream validation, network, empty output, and output limit", () => {
  for (const name of ["AI_InvalidResponseDataError", "AI_JSONParseError", "AI_TypeValidationError"]) {
    expect(companionFailureDiagnostics({ name, message: "secret" })).toEqual({ reason: "invalidResponse" });
  }
  expect(companionFailureDiagnostics(new TypeError("Failed to fetch"))).toEqual({ reason: "network" });
  expect(companionFailureDiagnostics(new TypeError("Cannot read property"))).toBeUndefined();
  expect(companionFailureDiagnostics(new Error("No text returned."))).toEqual({ reason: "emptyResponse" });
  expect(companionFailureDiagnostics(new Error("Response limit exceeded."))).toEqual({ reason: "responseLimit" });
});

test("distinguishes gateway timeouts and server failures from rejected requests", () => {
  for (const status of [408, 504]) {
    expect(companionFailureDiagnostics({ statusCode: status, responseBody: '{"error":{"message":"upstream timed out"}}' }))
      .toEqual({ reason: "timeout", status, gatewayMessage: "upstream timed out" });
  }
  for (const status of [500, 502, 503]) {
    expect(companionFailureDiagnostics({ status })).toEqual({ reason: "server", status });
  }
  expect(companionFailureDiagnostics({ status: 400 })).toEqual({ reason: "http", status: 400 });
});

test("never attaches plain-text or message-less response bodies to diagnostics", () => {
  expect(companionFailureDiagnostics({ statusCode: 502, responseBody: "<html>bad gateway</html>" }))
    .toEqual({ reason: "server", status: 502 });
  expect(companionFailureDiagnostics({ statusCode: 503, responseBody: '{"upstream":"one-api"}' }))
    .toEqual({ reason: "server", status: 503 });
});

test("keeps the gateway's own model routing reason for New API style bodies", () => {
  expect(companionFailureDiagnostics({
    statusCode: 503,
    responseBody: '{"error":{"message":"分组 svip 下模型 glm-5.3-flash 无可用渠道","type":"new_api_error"}}',
  })).toEqual({ reason: "server", status: 503, gatewayMessage: "分组 svip 下模型 glm-5.3-flash 无可用渠道" });
});

test("classifies wrapped network errors without exposing cause data or looping", () => {
  expect(companionFailureDiagnostics({ name: "AI_APICallError", cause: new TypeError("fetch failed") })).toEqual({ reason: "network" });
  expect(companionFailureDiagnostics(new Error("net::ERR_CONNECTION_REFUSED"))).toEqual({ reason: "network" });
  const circular = { message: "secret" }; circular.cause = circular;
  expect(companionFailureDiagnostics(circular)).toBeUndefined();
});
