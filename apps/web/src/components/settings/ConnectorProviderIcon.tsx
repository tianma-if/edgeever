import type { ConnectorCategory } from "@edgeever/connectors";
import { FileText, HardDrive, Mail, Plug, Rss } from "lucide-react";
import feishuLogo from "@/assets/connector-logos/feishu.png?url";
import notionLogo from "@/assets/import-logos/notion.png?url";
import { cn } from "@/lib/utils";

const PROVIDER_LOGOS: Record<string, string> = {
  notion: notionLogo,
  "feishu-docs": feishuLogo,
};

export function ConnectorProviderIcon({
  providerId,
  category,
  className,
}: {
  providerId: string;
  category?: ConnectorCategory;
  className?: string;
}) {
  const logoSrc = PROVIDER_LOGOS[providerId];
  const classes = cn("size-4 shrink-0", className);

  if (logoSrc) {
    return <img src={logoSrc} alt="" aria-hidden="true" className={cn(classes, "object-contain")} />;
  }

  if (providerId === "email-imap" || category === "email") {
    return <Mail aria-hidden="true" className={cn(classes, "text-foreground/80")} />;
  }
  if (category === "docs") {
    return <FileText aria-hidden="true" className={cn(classes, "text-foreground/80")} />;
  }
  if (category === "storage") {
    return <HardDrive aria-hidden="true" className={cn(classes, "text-foreground/80")} />;
  }
  if (category === "feed") {
    return <Rss aria-hidden="true" className={cn(classes, "text-foreground/80")} />;
  }

  return <Plug aria-hidden="true" className={cn(classes, "text-foreground/80")} />;
}
