import type { ReactNode } from "react";
import { BackIcon } from "@/components/icons";
import { TextLink } from "@/components/text-link";

/** The top of every page: the way back, the title with its status, a line about it, and what can be done. */
export function PageHeader({ back, title, status, actions, children }: {
  back?: { href: string; label: string }; title: string; status?: ReactNode; actions?: ReactNode; children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5 lg:flex-nowrap">
      <div className="min-w-0">
        {back && (
          <TextLink href={back.href} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <BackIcon className="size-4" />{back.label}
          </TextLink>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="text-3xl font-semibold tracking-[-0.022em]">{title}</h1>
          {status}
        </div>
        {children && <p className="mt-1.5 max-w-[72ch] text-base text-muted-foreground">{children}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-3">{actions}</div>}
    </div>
  );
}
