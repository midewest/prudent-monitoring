export function SignOutButton() {
  return (
    <form action="/auth/sign-out" method="post">
      <button
        type="submit"
        className="rounded-md border border-foreground/30 px-3 py-1.5 text-sm font-medium outline-offset-2 focus-visible:outline-2"
      >
        Sign out
      </button>
    </form>
  );
}
