"use client";

import { useActionState } from "react";
import { signIn } from "@/lib/auth/actions";

const field =
  "mt-1.5 w-full rounded-lg border border-input px-3 py-2.5 text-base outline-offset-2 focus-visible:border-ring focus-visible:outline-2";

export function LoginForm() {
  const [state, action, pending] = useActionState(signIn, null);
  return (
    <form action={action} className="mt-8 flex flex-col gap-5">
      <label className="text-sm font-medium">
        Email
        <input
          name="email"
          type="email"
          autoComplete="username"
          required
          defaultValue={state?.email}
          aria-describedby={state ? "sign-in-error" : undefined}
          className={field}
        />
      </label>
      <label className="text-sm font-medium">
        Password
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-describedby={state ? "sign-in-error" : undefined}
          className={field}
        />
      </label>
      <p id="sign-in-error" role="alert" className="text-sm text-destructive empty:hidden">
        {state?.error}
      </p>
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground shadow-lg shadow-brand/30 outline-offset-2 transition-transform hover:-translate-y-0.5 focus-visible:outline-2 disabled:translate-y-0 disabled:opacity-60"
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
