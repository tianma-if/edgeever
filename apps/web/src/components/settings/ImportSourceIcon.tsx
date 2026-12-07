import { cn } from "@/lib/utils";
import type { ImportSourceMeta } from "./import-sources";

export function ImportSourceIcon({
  source,
  className,
}: {
  source: Pick<ImportSourceMeta, "logo" | "monochrome">;
  className?: string;
}) {
  const classes = cn("size-4 shrink-0", className);
  if (source.monochrome) {
    // Masks let monochrome marks follow foreground color across light and dark themes.
    return (
      <span
        aria-hidden="true"
        className={cn(classes, "bg-foreground")}
        style={{
          maskImage: `url("${source.logo}")`,
          WebkitMaskImage: `url("${source.logo}")`,
          maskSize: "contain",
          WebkitMaskSize: "contain",
          maskPosition: "center",
          WebkitMaskPosition: "center",
          maskRepeat: "no-repeat",
          WebkitMaskRepeat: "no-repeat",
        }}
      />
    );
  }
  return <img src={source.logo} alt="" aria-hidden="true" className={cn(classes, "object-contain")} />;
}
