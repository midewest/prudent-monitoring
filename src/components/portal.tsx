import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { LogoMark } from "@/components/logo";
import { NavLinks, PlainNavLinks, type NavLink } from "@/components/nav-links";
import { SignOutButton } from "@/components/sign-out-button";
import { requireRole } from "@/lib/auth/access";
import { HOME_PATH, type Role } from "@/lib/auth/roles";

const LINKS: Record<Role, NavLink[]> = {
  prudent: [
    { href: "/prudent", label: "Overview", icon: "portfolio" }, { href: "/prudent/prices", label: "Market references", icon: "market" },
    { href: "/prudent/audit", label: "Audit trail", icon: "audit" },
  ],
  investor: [{ href: "/investor", label: "Portfolio", icon: "portfolio" }],
  investee: [{ href: "/investee", label: "Your transactions", icon: "portfolio" }],
};
const ROLE: Record<Role, string> = { prudent: "Prudent", investor: "Investor", investee: "Investee" };

/**
 * The frame around every page of one role's area: a rail beside the page, or a bar above it on small screens.
 * It is not what protects them: a layout does not run again when moving between its pages, so each page and
 * action calls requireRole() itself, and renders nothing before that.
 */
export function Portal({ role, children }: { role: Role; children: ReactNode }) {
  return (
    <>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 bg-ink px-4 pt-4 pb-3 text-white sm:px-6 lg:fixed lg:inset-y-0 lg:left-0 lg:z-20 lg:w-64 lg:flex-col lg:flex-nowrap lg:items-stretch lg:gap-0 lg:overflow-y-auto lg:p-4 dark:lg:border-r">
        <Link href={HOME_PATH[role]} className="flex items-center gap-2.5 rounded-lg font-semibold tracking-tight outline-offset-4 focus-visible:outline-2 focus-visible:outline-white lg:px-2 lg:pt-2 lg:pb-7">
          <LogoMark />Prudent Monitoring
        </Link>
        <nav aria-label="Main" className="order-last -mx-1 w-full overflow-x-auto lg:order-none lg:mx-0 lg:w-auto lg:overflow-visible">
          <Suspense fallback={<PlainNavLinks links={LINKS[role]} />}><NavLinks links={LINKS[role]} /></Suspense>
        </nav>
        <div className="ml-auto flex items-center gap-3 lg:mt-auto lg:ml-0 lg:flex-col lg:items-stretch lg:gap-2 lg:border-t lg:border-white/12 lg:pt-4">
          <Suspense fallback={null}><SignedInAs role={role} /></Suspense>
          <SignOutButton />
        </div>
      </header>
      <main className="flex-1 lg:pl-64">
        <div className="mx-auto w-full max-w-[84rem] px-4 py-8 sm:px-6 lg:px-10 lg:py-10">{children}</div>
      </main>
    </>
  );
}

async function SignedInAs({ role }: { role: Role }) {
  const { name, organization } = await requireRole(role);
  return (
    <div className="flex min-w-0 items-center gap-3 lg:px-2 lg:py-1">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-white/12 text-sm font-semibold">
        {name.split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase()}
      </span>
      <p className="min-w-0 text-xs text-white/65 max-sm:sr-only">
        <span className="sr-only">Signed in as </span>
        <strong className="block truncate text-sm font-medium text-white">{name}</strong>
        <span className="block truncate">{organization && organization.name !== name ? organization.name : ROLE[role]}</span>
      </p>
    </div>
  );
}
