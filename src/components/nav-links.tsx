"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AuditIcon, InvesteesIcon, MarketIcon, PortfolioIcon } from "@/components/icons";

const ICONS = { portfolio: PortfolioIcon, investees: InvesteesIcon, market: MarketIcon, audit: AuditIcon };
export type NavLink = { href: string; label: string; icon: keyof typeof ICONS };

const Links = ({ links, path }: { links: NavLink[]; path?: string }) => {
  // The page itself, or the section it belongs to: a transaction is part of the portfolio, which comes first.
  const within = path && (links.find(({ href }) => href === path) ?? links.findLast(({ href }) => path.startsWith(`${href}/`)));
  return (
    <ul className="flex gap-1 xl:flex-col">
      {links.map((link) => {
        const { href, label, icon } = link;
        const Icon = ICONS[icon];
        return (
          <li key={href}>
            <Link
              href={href} aria-current={href === path ? "page" : link === within ? "true" : undefined}
              className="group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap text-white/70 outline-offset-2 transition-colors hover:bg-white/8 hover:text-white focus-visible:outline-2 focus-visible:outline-white aria-[current]:bg-white/12 aria-[current]:text-white xl:py-2.5"
            >
              <Icon className="text-white/55 transition-colors group-hover:text-white group-aria-[current]:text-white max-xl:hidden" />
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
};

export const NavLinks = ({ links }: { links: NavLink[] }) => <Links links={links} path={usePathname()} />;
/** The same links while the address isn't known yet. */
export const PlainNavLinks = ({ links }: { links: NavLink[] }) => <Links links={links} />;
