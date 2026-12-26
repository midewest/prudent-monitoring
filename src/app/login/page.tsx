import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageLoading } from "@/components/page-loading";
import { getAccess } from "@/lib/auth/access";
import { HOME_PATH, NO_ACCESS_PATH } from "@/lib/auth/roles";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-6 py-16">
      <h1 className="text-2xl font-semibold">Prudent Monitoring</h1>
      <Suspense fallback={<PageLoading />}>
        <SignIn searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function SignIn({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const access = await getAccess();
  if (access.status === "ok") redirect(HOME_PATH[access.viewer.role]);
  if (access.status === "no-access") redirect(NO_ACCESS_PATH);

  const { ended } = await searchParams;
  return (
    <>
      <p className="mt-2 text-sm opacity-70">
        {ended ? "Your session has ended. Please sign in again." : "Sign in to continue."}
      </p>
      <LoginForm />
    </>
  );
}
