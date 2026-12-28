import type { ConnectorCategory } from "@edgeever/connectors";
import { FileText, HardDrive, Mail, Plug, Rss } from "lucide-react";
import { cn } from "@/lib/utils";

export function ConnectorProviderIcon({
  category,
  className,
}: {
  providerId?: string;
  category?: ConnectorCategory;
  className?: string;
}) {
  const classes = cn("size-4 shrink-0", className);

  if (category === "email") {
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

export function formatConnectorProviderShortName(
  providerId: string,
  _t?: (key: string) => string,
): string {
  return providerId;
}
