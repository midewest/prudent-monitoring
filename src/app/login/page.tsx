import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LogoMark } from "@/components/logo";
import { PageLoading } from "@/components/page-loading";
import { getAccess } from "@/lib/auth/access";
import { HOME_PATH, NO_ACCESS_PATH } from "@/lib/auth/roles";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

const STAGES = ["Draft", "Verified", "Published"] as const;

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="grid w-full flex-1 lg:grid-cols-[1.2fr_1fr]">
      <section className="relative flex flex-col justify-between gap-10 overflow-hidden bg-ink p-8 text-white lg:p-14">
        <span aria-hidden className="pointer-events-none absolute -right-32 -bottom-40 size-[34rem] rounded-full bg-linear-to-tr from-brand-deep via-brand to-brand-bright opacity-90" />
        <span aria-hidden className="hatch pointer-events-none absolute -top-24 -right-16 size-80 rounded-full text-brand-bright/30" />
        <span aria-hidden className="relative"><LogoMark className="size-12" /></span>
        <div className="relative">
          <p className="font-display text-5xl leading-[0.98] font-extrabold tracking-tighter lg:text-7xl">
            Verified,<br />not claimed.
          </p>
          <p className="mt-5 max-w-md text-base text-white/80">
            Independent monitoring of financed transactions: what was procured, what has been repaid and what needs attention.
          </p>
        </div>
        <ol aria-label="How a report reaches investors" className="relative flex flex-wrap items-center gap-2 text-sm font-semibold">
          {STAGES.map((stage, i) => (
            <li key={stage} className="flex items-center gap-2">
              <span className="rounded-full border border-white/30 bg-ink/60 px-4 py-1.5 backdrop-blur">{stage}</span>
              {i < STAGES.length - 1 && <span aria-hidden className="text-white/60">→</span>}
            </li>
          ))}
        </ol>
      </section>
      <div className="flex items-center justify-center px-6 py-12">
        <div className="card w-full max-w-sm p-8">
          <h1 className="text-2xl font-semibold">Prudent Monitoring</h1>
          <Suspense fallback={<PageLoading />}>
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
      <p className="mt-2 text-sm text-muted-foreground">
        {ended ? "Your session has ended. Please sign in again." : "Sign in to continue."}
      </p>
      <LoginForm />
    </>
  );
}
