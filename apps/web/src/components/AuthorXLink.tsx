import { type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export const AUTHOR_X_HANDLE = "@tianma_if";
export const AUTHOR_X_URL = "https://x.com/tianma_if";

export const XMark = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

export const AuthorXLink = ({
  children,
  className,
  href = AUTHOR_X_URL,
  iconClassName,
  label,
  showTooltip = true,
}: {
  children?: ReactNode;
  className?: string;
  href?: string;
  iconClassName?: string;
  label?: string;
  showTooltip?: boolean;
}) => {
  const { t } = useTranslation();
  const resolvedTitle = label ?? t("authorX.tooltip");
  const link = (
    <a
      aria-label={children ? undefined : resolvedTitle}
      className={cn("inline-flex items-center gap-2", className)}
      href={href}
      rel="noopener noreferrer"
      target="_blank"
    >
      <XMark className={cn("h-4 w-4 shrink-0", iconClassName)} />
      {children}
    </a>
  );

  if (!showTooltip) return link;

  return (
    <TooltipProvider delayDuration={0} skipDelayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>{link}</TooltipTrigger>
        <TooltipContent side="bottom">{resolvedTitle}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};
