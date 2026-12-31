import type { ComponentProps } from "react";
import { CheckCircle2, LoaderCircle, CircleAlert } from "lucide-react";
import { Button as SharedButton } from "../../../web/src/components/ui/button";
export { Input } from "../../../web/src/components/ui/input";

export function Button({ variant = "soft", className = "", ...props }: ComponentProps<typeof SharedButton>) {
  const styles = variant === "soft" || variant === "solid"
    ? "border border-border bg-muted text-foreground hover:bg-accent hover:text-foreground"
    : variant === "ghost"
      ? "border-transparent bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground"
      : "border border-border bg-card text-foreground/85 hover:bg-muted/70 hover:text-foreground";
  return <SharedButton variant={variant === "solid" ? "soft" : variant} className={`${styles} ${className}`} {...props} />;
}

export type Feedback = { message: string; kind?: "normal" | "success" | "error" };
export function Status({ message, kind = "normal", busy = false, id = "status", className = "" }: Feedback & { busy?: boolean; id?: string; className?: string }) {
  const Icon = busy ? LoaderCircle : kind === "success" ? CheckCircle2 : kind === "error" ? CircleAlert : null;
  const tone = kind === "error" ? "text-rose-700 dark:text-rose-300" : kind === "success" ? "text-foreground/85" : "text-muted-foreground";
  const iconTone = kind === "error" ? "text-rose-600 dark:text-rose-400" : kind === "success" ? "text-foreground/75" : "text-muted-foreground";
  return <p id={id} role="status" aria-atomic="true" data-kind={kind} className={`flex items-start gap-2 text-xs leading-5 ${message ? "mt-3" : ""} ${tone} ${className}`}>
    {message && Icon && <Icon aria-hidden="true" className={`mt-[3px] size-3.5 shrink-0 ${iconTone} ${busy ? "animate-spin motion-reduce:animate-none" : ""}`} />}{message}
  </p>;
}
