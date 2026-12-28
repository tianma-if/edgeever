export const redirectSystemPath = ({ path }: { path: string; initial: boolean }) => {
  try {
    const parsed = new URL(path, "edgeever://app");
    if (parsed.hostname === "expo-sharing") return "/";
    if (
      (parsed.hostname === "auth" && parsed.pathname === "/callback") ||
      parsed.pathname === "/auth/callback" ||
      parsed.pathname === "/_cloud/auth/native/app-callback"
    ) {
      return "/";
    }
    return path;
  } catch {
    return "/";
  }
};
