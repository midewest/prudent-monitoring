import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LogoMark } from "@/components/logo";
import { PageLoading } from "@/components/page-loading";
import { getAccess } from "@/lib/auth/access";
import { HOME_PATH, NO_ACCESS_PATH } from "@/lib/auth/roles";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

const STAGES = [
  { name: "Draft", meaning: "Prudent records what was found. Nobody else can see it." },
  { name: "Verified", meaning: "Prudent signs off the figures and the evidence." },
  { name: "Published", meaning: "Investors and investees see it, and it can no longer change." },
];

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="grid w-full flex-1 lg:grid-cols-[1.15fr_1fr]">
      <section className="flex flex-col justify-between gap-12 bg-brand p-6 text-white sm:p-10 lg:p-14 xl:p-16">
        <p className="flex items-center gap-3 font-semibold tracking-tight"><LogoMark inverse className="size-9" />Prudent Monitoring</p>
        <div>
          <p className="text-5xl leading-[1.02] font-semibold tracking-[-0.035em] sm:text-6xl xl:text-7xl">
            Verified,<br />not claimed.
          </p>
          <p className="mt-6 max-w-[46ch] text-lg text-white/90">
            Independent monitoring of financed transactions: what was procured, what has been repaid and what needs attention.
          </p>
        </div>
        <ol aria-label="How a report reaches investors" className="hidden gap-6 border-t border-white/25 pt-6 sm:grid sm:grid-cols-3">
          {STAGES.map(({ name, meaning }) => (
            <li key={name}><p className="font-semibold">{name}</p><p className="mt-1 text-sm text-white/85">{meaning}</p></li>
          ))}
        </ol>
      </section>
      <div className="flex items-center justify-center bg-card px-6 py-12 sm:px-10">
        <div className="w-full max-w-sm">
          <h1 className="text-3xl font-semibold tracking-[-0.022em]">Sign in</h1>
          <Suspense fallback={<PageLoading small />}>
            <SignIn searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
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
      <p className="mt-2 text-base text-muted-foreground">
        {ended ? "Your session has ended. Please sign in again." : "Use your Prudent Monitoring account."}
      </p>
      <LoginForm />
    </>
  );
}
