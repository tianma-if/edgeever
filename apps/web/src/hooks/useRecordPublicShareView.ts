import { useEffect, useRef } from "react";
import type { ShareManagementKind } from "@edgeever/shared";
import { api } from "@/lib/api";

export const useRecordPublicShareView = (
  kind: ShareManagementKind,
  token: string,
  enabled: boolean,
) => {
  const reportedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || !token) return;
    const key = `${kind}:${token}`;
    if (reportedRef.current === key) return;
    reportedRef.current = key;
    void api.recordPublicShareView({ kind, token }).catch(() => {
      if (reportedRef.current === key) reportedRef.current = null;
    });
  }, [enabled, kind, token]);
};
