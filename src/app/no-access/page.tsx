import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageLoading } from "@/components/page-loading";
import { SignOutButton } from "@/components/sign-out-button";
import { getAccess } from "@/lib/auth/access";
import { HOME_PATH, LOGIN_PATH, SESSION_ENDED_PATH } from "@/lib/auth/roles";

export const metadata: Metadata = { title: "Account not set up" };

/** Signed in, but the profile is missing or incomplete. */
export default function NoAccessPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-6 py-16">
      <Suspense fallback={<PageLoading />}>
        <NoAccess />
      </Suspense>
    </main>
  );
}

async function NoAccess() {
  const access = await getAccess();
  if (access.status === "ok") redirect(HOME_PATH[access.viewer.role]);
  if (access.status === "signed-out") redirect(access.ended ? SESSION_ENDED_PATH : LOGIN_PATH);
  return (
    <>
      <h1 className="text-2xl font-semibold">Your account isn&apos;t set up yet</h1>
      <p className="mt-2 mb-6 text-sm opacity-70">
        You&apos;re signed in, but your account isn&apos;t linked to a role or organisation. Please
        contact Prudent, then sign in again.
      </p>
      <SignOutButton />
    </>
  );
}
