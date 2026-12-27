import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { LogoMark } from "@/components/logo";
import { NavLinks, PlainNavLinks, type NavLink } from "@/components/nav-links";
import { SignOutButton } from "@/components/sign-out-button";
import { requireRole } from "@/lib/auth/access";
import { HOME_PATH, type Role } from "@/lib/auth/roles";

const LINKS: Record<Role, NavLink[]> = {
  prudent: [
    { href: "/prudent", label: "Overview", icon: "portfolio" }, { href: "/prudent/investees", label: "Investees", icon: "investees" },
    { href: "/prudent/prices", label: "Market references", icon: "market" },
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
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 bg-ink px-4 pt-4 pb-3 text-white sm:px-6 xl:fixed xl:inset-y-0 xl:left-0 xl:z-20 xl:w-64 xl:flex-col xl:flex-nowrap xl:items-stretch xl:gap-0 xl:overflow-y-auto xl:p-4 dark:xl:border-r">
        <Link href={HOME_PATH[role]} className="flex items-center gap-2.5 rounded-lg font-semibold tracking-tight outline-offset-4 focus-visible:outline-2 focus-visible:outline-white xl:px-2 xl:pt-2 xl:pb-7">
          <LogoMark />Prudent Monitoring
        </Link>
        <nav aria-label="Main" className="order-last -mx-1 w-full overflow-x-auto xl:order-none xl:mx-0 xl:w-auto xl:overflow-visible">
          <Suspense fallback={<PlainNavLinks links={LINKS[role]} />}><NavLinks links={LINKS[role]} /></Suspense>
        </nav>
        <div className="ml-auto flex items-center gap-3 xl:mt-auto xl:ml-0 xl:flex-col xl:items-stretch xl:gap-2 xl:border-t xl:border-white/12 xl:pt-4">
          <Suspense fallback={null}><SignedInAs role={role} /></Suspense>
          <SignOutButton />
        </div>
      </header>
      <main className="flex-1 xl:pl-64">
        <div className="mx-auto w-full max-w-[84rem] px-4 py-8 sm:px-6 lg:px-10 lg:py-10">{children}</div>
      </main>
    </>
  );
}

async function SignedInAs({ role }: { role: Role }) {
  const { name, organization } = await requireRole(role);
  return (
    <div className="flex min-w-0 items-center gap-3 xl:px-2 xl:py-1">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-white/12 text-sm font-semibold">
        {name.split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase()}
      </span>
      <p className="min-w-0 text-xs text-white/65 max-sm:sr-only [&_strong]:block [&_strong]:truncate [&_strong]:text-sm [&_strong]:font-medium [&_strong]:text-white">
        <span className="sr-only">Signed in as </span>
        <strong>{name}</strong>
        <span className="block truncate">{organization && organization.name !== name ? organization.name : ROLE[role]}</span>
      </p>
    </div>
  );
}
