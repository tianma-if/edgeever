import type { ComponentProps } from "react";
import * as Primitive from "@radix-ui/react-popover";
import { cn } from "@/lib/utils";

export const Popover = Primitive.Root;
export const PopoverAnchor = Primitive.Anchor;
export const PopoverTrigger = Primitive.Trigger;

export function PopoverContent({ className, ...props }: ComponentProps<typeof Primitive.Content>) {
  return <Primitive.Portal>
    <Primitive.Content align="start" sideOffset={4} collisionPadding={8}
      className={cn("z-50 max-h-[var(--radix-popover-content-available-height)] overflow-auto rounded-md border bg-card text-foreground shadow-md outline-none", className)}
      {...props} />
  </Primitive.Portal>;
}
