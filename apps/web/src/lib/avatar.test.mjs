import { describe, expect, test } from "bun:test";
import { resolveAvatarInitials, resolveSafeAvatarUrl } from "./avatar";

describe("resolveSafeAvatarUrl", () => {
  test("accepts https and http URLs and rejects unsafe or blank values", () => {
    expect(resolveSafeAvatarUrl("https://avatars.githubusercontent.com/u/12345?v=4")).toBe(
      "https://avatars.githubusercontent.com/u/12345?v=4",
    );
    expect(resolveSafeAvatarUrl("https://lh3.googleusercontent.com/a/example=s96-c")).toBe(
      "https://lh3.googleusercontent.com/a/example=s96-c",
    );
    expect(resolveSafeAvatarUrl("javascript:alert(1)")).toBeNull();
    expect(resolveSafeAvatarUrl("data:image/svg+xml,<svg/>")).toBeNull();
    expect(resolveSafeAvatarUrl("   ")).toBeNull();
    expect(resolveSafeAvatarUrl(null)).toBeNull();
  });
});

describe("resolveAvatarInitials", () => {
  test("extracts crisp initials from Latin, CJK, email, and numeric identities", () => {
    expect(resolveAvatarInitials({ displayName: "Shihao Ma", username: "a@example.com" })).toBe("SM");
    expect(resolveAvatarInitials({ displayName: "Shihao Ma", username: "a@example.com" }, 1)).toBe("S");
    expect(resolveAvatarInitials({ displayName: "Alice", username: "alice@example.com" })).toBe("A");
    expect(resolveAvatarInitials({ displayName: "张三", username: "zhangsan@qq.com" })).toBe("张");
    expect(resolveAvatarInitials({ displayName: "天马行空", username: "tm" }, 1)).toBe("天");
    expect(resolveAvatarInitials({ displayName: "1245207870", username: "1245207870@qq.com" })).toBe("12");
    expect(resolveAvatarInitials({ displayName: "1245207870", username: "1245207870@qq.com" }, 1)).toBe("1");
    expect(resolveAvatarInitials({ displayName: null, username: "john.doe@icloud.com" })).toBe("JD");
    expect(resolveAvatarInitials({ displayName: null, username: "octocat" })).toBe("O");
    expect(resolveAvatarInitials({ displayName: "🚀 Launch", username: "x" })).toBe("L");
    expect(resolveAvatarInitials({ displayName: "   ", username: "---" })).toBeNull();
    expect(resolveAvatarInitials(null)).toBeNull();
  });
});
