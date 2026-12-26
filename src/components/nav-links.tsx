"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavLink = { href: string; label: string };

const Links = ({ links, current }: { links: NavLink[]; current?: string }) => (
  <ul className="flex flex-wrap gap-x-5 gap-y-1">
    {links.map(({ href, label }) => (
      <li key={href}>
        <Link
          href={href} aria-current={href === current ? "page" : undefined}
          className="text-muted-foreground underline-offset-8 outline-offset-4 hover:text-foreground focus-visible:outline-2 aria-[current=page]:text-foreground aria-[current=page]:underline"
        >
          {label}
        </Link>
      </li>
    ))}
  </ul>
);

export const NavLinks = ({ links }: { links: NavLink[] }) => <Links links={links} current={usePathname()} />;
/** The same links while the address isn't known yet. */
export const PlainNavLinks = ({ links }: { links: NavLink[] }) => <Links links={links} />;
