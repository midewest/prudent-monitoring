"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { signIn } from "@/lib/auth/actions";

const field =
  "mt-2 h-11 w-full rounded-lg border border-input bg-card px-3 text-base font-normal outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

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
      <Button type="submit" size="lg" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</Button>
    </form>
  );
}
