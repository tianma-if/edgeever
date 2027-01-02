import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export const ClipboardCopyNotice = ({
  children,
  status,
  showFullText = false,
}: {
  children: ReactNode;
  status: "copied" | "error";
  showFullText?: boolean;
}) => {
  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className={cn(
        "fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 z-[120] inline-flex max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-md px-3 py-2 text-sm font-medium shadow-lg sm:max-w-xl",
        showFullText && "pointer-events-none w-max max-lg:bottom-[calc(5rem+env(safe-area-inset-bottom))]",
        status === "copied" ? "bg-slate-900 text-slate-50" : "bg-rose-600 text-rose-50",
      )}
      role={status === "copied" ? "status" : "alert"}
    >
      <span className={showFullText ? "min-w-0 [overflow-wrap:anywhere]" : "min-w-0 truncate"}>{children}</span>
    </div>,
    document.body,
  );
};
