import { describe, expect, test } from "bun:test";
import { generateSharePassword, isValidSharePassword } from "./share-password.ts";

describe("generateSharePassword", () => {
  test("returns a readable password that satisfies the shared rule", () => {
    const password = generateSharePassword();
    expect(password).toHaveLength(9);
    expect(password).toMatch(/^[a-z0-9]{4}-[a-z0-9]{4}$/);
    expect(password[4]).toBe("-");
    expect(isValidSharePassword(password)).toBe(true);
  });

  test("does not repeat the same password across draws", () => {
    const passwords = new Set(Array.from({ length: 20 }, () => generateSharePassword()));
    expect(passwords.size).toBe(20);
  });
});
