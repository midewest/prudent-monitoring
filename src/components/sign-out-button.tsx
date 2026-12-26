export function SignOutButton() {
  return (
    <form action="/auth/sign-out" method="post">
      <button
        type="submit"
        className="rounded-full border border-current/30 px-4 py-1.5 text-sm font-medium outline-offset-2 transition-colors hover:bg-current/10 focus-visible:outline-2"
      >
        Sign out
      </button>
    </form>
  );
}
