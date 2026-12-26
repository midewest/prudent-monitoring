import { Portal } from "@/components/portal";

export default function InvesteeLayout({ children }: LayoutProps<"/investee">) {
  return <Portal role="investee">{children}</Portal>;
}
