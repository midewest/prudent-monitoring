import { TextLink } from "@/components/text-link";

export default function PrudentNotFound() {
  return (
    <>
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        There is nothing at this address. Go back to the <TextLink href="/prudent" className="underline">portfolio overview</TextLink>.
      </p>
    </>
  );
}
