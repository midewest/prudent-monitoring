import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { LogoMark } from "@/components/logo";
import { NavLinks, PlainNavLinks, type NavLink } from "@/components/nav-links";
import { SignOutButton } from "@/components/sign-out-button";
import { requireRole } from "@/lib/auth/access";
import { HOME_PATH, type Role } from "@/lib/auth/roles";

const LINKS: Record<Role, NavLink[]> = {
  prudent: [{ href: "/prudent", label: "Overview" }, { href: "/prudent/prices", label: "Market references" }, { href: "/prudent/audit", label: "Audit trail" }],
  investor: [{ href: "/investor", label: "Portfolio" }],
  investee: [{ href: "/investee", label: "Your transactions" }],
};

/**
 * The frame around every page of one role's area. It is not what protects them: a layout does not run
 * again when moving between its pages, so each page and action calls requireRole() itself, and renders
 * nothing before that.
 */
export function Portal({ role, children }: { role: Role; children: ReactNode }) {
  return (
    <>
      <header className="bg-ink text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-3 px-4 py-4 sm:px-6">
          <Link href={HOME_PATH[role]} className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight outline-offset-4 focus-visible:outline-2">
            <LogoMark />Prudent Monitoring
          </Link>
          <nav aria-label="Main" className="text-sm">
            <Suspense fallback={<PlainNavLinks links={LINKS[role]} />}><NavLinks links={LINKS[role]} /></Suspense>
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-4 text-sm text-white/75 [&_strong]:text-white">
            <Suspense fallback={null}><SignedInAs role={role} /></Suspense>
            <SignOutButton />
          </div>
        </div>
        <div aria-hidden className="h-1 bg-linear-to-r from-brand-deep via-brand to-brand-bright" />
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">{children}</main>
    </>
  );
}

async function SignedInAs({ role }: { role: Role }) {
  const { name, organization } = await requireRole(role);
  return <p>Signed in as <strong>{name}</strong>{organization && organization.name !== name && `, ${organization.name}`}</p>;
}
