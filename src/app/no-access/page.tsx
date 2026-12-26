import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LogoMark } from "@/components/logo";
import { PageLoading } from "@/components/page-loading";
import { SignOutButton } from "@/components/sign-out-button";
import { getAccess } from "@/lib/auth/access";
import { HOME_PATH, LOGIN_PATH, SESSION_ENDED_PATH } from "@/lib/auth/roles";

export const metadata: Metadata = { title: "Account not set up" };

/** Signed in, but the profile is missing or incomplete. */
export default function NoAccessPage() {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="panel w-full max-w-lg p-6 sm:p-10">
        <LogoMark className="size-10" />
        <Suspense fallback={<PageLoading small />}>
          <NoAccess />
        </Suspense>
      </div>
    </main>
  );
}

async function NoAccess() {
  const access = await getAccess();
  if (access.status === "ok") redirect(HOME_PATH[access.viewer.role]);
  if (access.status === "signed-out") redirect(access.ended ? SESSION_ENDED_PATH : LOGIN_PATH);
  return (
    <>
      <h1 className="mt-6 text-2xl font-semibold tracking-tight">Your account isn&apos;t set up yet</h1>
      <p className="mt-2 mb-5 text-sm text-muted-foreground">
        You&apos;re signed in, but your account isn&apos;t linked to a role or organisation. Please
        contact Prudent, then sign in again.
      </p>
      <div className="-ml-3 w-fit"><SignOutButton /></div>
    </>
  );
}
