import { describe, expect, test } from "bun:test";
import {
  generateSharePassword,
  isValidSharePassword,
  SHARE_PASSWORD_MAX_LENGTH,
  SHARE_PASSWORD_MIN_LENGTH,
} from "./share-password.ts";
import { AssetShareUpdateSchema, MemoShareUpdateSchema, NotebookShareUpdateSchema } from "./schemas.ts";

describe("share password rules", () => {
  test("accepts the documented safe character set and length boundaries", () => {
    expect(SHARE_PASSWORD_MIN_LENGTH).toBe(4);
    expect(SHARE_PASSWORD_MAX_LENGTH).toBe(64);
    expect(isValidSharePassword("aB3_")).toBe(true);
    expect(isValidSharePassword("Aa0-_!@#$%&*")).toBe(true);
    expect(isValidSharePassword("A".repeat(31) + "-" + "b".repeat(32))).toBe(true);
  });

  test("rejects passwords outside the length range", () => {
    expect(isValidSharePassword("")).toBe(false);
    expect(isValidSharePassword("abc")).toBe(false);
    expect(isValidSharePassword("x".repeat(65))).toBe(false);
  });

  test("rejects whitespace and shell- or URL-hostile characters", () => {
    for (const value of [
      " abc",
      "abc ",
      "ab cd",
      'abcd"',
      "abcd'",
      "abcd/ef",
      "abcd\\ef",
      "abcd:ef",
      "abcd<ef",
      "abcd`ef",
    ]) {
      expect(isValidSharePassword(value)).toBe(false);
    }
  });

  test("generates a four-hyphen-four password that satisfies the shared rule", () => {
    for (let index = 0; index < 20; index++) {
      const password = generateSharePassword();
      expect(password).toMatch(/^[a-z0-9]{4}-[a-z0-9]{4}$/);
      expect(isValidSharePassword(password)).toBe(true);
    }
  });

  test("all public share update schemas enforce the same password rule", () => {
    for (const schema of [MemoShareUpdateSchema, NotebookShareUpdateSchema, AssetShareUpdateSchema]) {
      expect(schema.safeParse({ password: "aB3_" }).success).toBe(true);
      expect(schema.safeParse({ password: "ab cd" }).success).toBe(false);
      expect(schema.safeParse({ password: "abc" }).success).toBe(false);
      expect(schema.safeParse({ password: "x".repeat(65) }).success).toBe(false);
    }
  });
});
