import type { ReactNode } from "react";
import { cn } from "cn";
import { Label } from "@/components/ui/label";

/** What ties a control to its label, hint and error. */
export const controlProps = (id: string, error?: string) => ({
  id,
  "aria-invalid": error ? true : undefined,
  "aria-describedby": `${id}-help`,
});

/** The look of a native select, to match the other controls. */
export const SELECT =
  "h-9 w-full rounded-md border border-input bg-background px-2 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm";

export function FormField({ id, label, hint, error, children }: {
  id: string; label: string; hint?: ReactNode; error?: string; children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      <p id={`${id}-help`} className={cn("text-sm empty:hidden", error ? "text-destructive" : "text-muted-foreground")}>
        {error ?? hint}
      </p>
    </div>
  );
}
