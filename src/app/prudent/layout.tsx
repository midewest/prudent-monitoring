import { Portal } from "@/components/portal";

export default function PrudentLayout({ children }: LayoutProps<"/prudent">) {
  return <Portal role="prudent">{children}</Portal>;
}
