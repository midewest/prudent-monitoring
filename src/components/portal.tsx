import Link from "next/link";
import { Suspense, type ReactNode } from "react";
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
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-3 px-6 py-3">
          <Link href={HOME_PATH[role]} className="font-semibold outline-offset-4 focus-visible:outline-2">Prudent Monitoring</Link>
          <nav aria-label="Main" className="text-sm">
            <Suspense fallback={<PlainNavLinks links={LINKS[role]} />}><NavLinks links={LINKS[role]} /></Suspense>
          </nav>
          <div className="ml-auto flex items-center gap-4 text-sm">
            <Suspense fallback={null}><SignedInAs role={role} /></Suspense>
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">{children}</main>
    </>
  );
}

async function SignedInAs({ role }: { role: Role }) {
  const { name, organization } = await requireRole(role);
  return <p>Signed in as <strong>{name}</strong>{organization && organization.name !== name && `, ${organization.name}`}</p>;
}
