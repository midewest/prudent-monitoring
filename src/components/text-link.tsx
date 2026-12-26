import Link from "next/link";
import type { ComponentProps } from "react";
import { cn } from "cn";

export const TextLink = ({ className, ...props }: ComponentProps<typeof Link>) => (
  <Link className={cn("text-link underline-offset-4 outline-offset-2 hover:underline focus-visible:outline-2", className)} {...props} />
);
