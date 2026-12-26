import { NotFoundMessage } from "@/components/not-found-message";

export default function PrudentNotFound() {
  return <NotFoundMessage title="Page not found" back={{ href: "/prudent", label: "Portfolio overview" }}>There is nothing at this address.</NotFoundMessage>;
}
