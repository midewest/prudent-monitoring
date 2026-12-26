"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavLink = { href: string; label: string };

const Links = ({ links, current }: { links: NavLink[]; current?: string }) => (
  <ul className="flex flex-wrap gap-1">
    {links.map(({ href, label }) => (
      <li key={href}>
        <Link
          href={href} aria-current={href === current ? "page" : undefined}
          className="block rounded-full px-3.5 py-1.5 font-medium text-white/70 outline-offset-2 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 aria-[current=page]:bg-brand aria-[current=page]:text-white"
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
