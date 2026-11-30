import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { notifyRepositoryMutation } from "@/lib/repository-events";

export const DesktopAttachmentWritebacks = ({ scope }: { scope: string }) => {
  const queryClient = useQueryClient();
  const bridge = window.edgeeverDesktop;

  useEffect(() => bridge?.onAttachmentResourceSaved?.((resource) => {
    notifyRepositoryMutation(scope, { type: "resource.updated", resource });
    void queryClient.invalidateQueries({ queryKey: ["resources"] });
  }), [bridge, queryClient, scope]);

  return null;
};
