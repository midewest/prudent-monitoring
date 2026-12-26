import { SignOutIcon } from "@/components/icons";

export function SignOutButton() {
  return (
    <form action="/auth/sign-out" method="post">
      <button
        type="submit"
        className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-current/75 outline-offset-2 transition-colors hover:bg-current/8 hover:text-current focus-visible:outline-2 focus-visible:outline-current"
      >
        <SignOutIcon />Sign out
      </button>
    </form>
  );
}
