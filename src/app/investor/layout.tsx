import { Portal } from "@/components/portal";

export default function InvestorLayout({ children }: LayoutProps<"/investor">) {
  return <Portal role="investor">{children}</Portal>;
}
