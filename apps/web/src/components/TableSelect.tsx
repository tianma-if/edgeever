import type { ReactNode } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

export function TableSelect({ value, onValueChange, children, placeholder, required, ...trigger }: {
  value: string; onValueChange: (value: string) => void; children: ReactNode;
  placeholder?: string; required?: boolean; disabled?: boolean; className?: string; "aria-label"?: string;
}) {
  // Radix reserves the empty string for placeholders. Prefix actual values, including the ungrouped option.
  return <Select value={placeholder && !value ? "" : `:${value}`} onValueChange={key => onValueChange(key.slice(1))}
    disabled={trigger.disabled} required={required}>
    <SelectTrigger {...trigger}><SelectValue placeholder={placeholder} /></SelectTrigger>
    <SelectContent className="max-h-[min(24rem,var(--radix-select-content-available-height))] max-w-[calc(100vw-1rem)] text-foreground">
      {children}
    </SelectContent>
  </Select>;
}

export function TableOption({ value, children, disabled }: { value: string; children: ReactNode; disabled?: boolean }) {
  return <SelectItem value={`:${value}`} disabled={disabled} className="break-words">{children}</SelectItem>;
}
