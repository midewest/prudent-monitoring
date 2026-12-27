import type { ReactNode } from "react";
import { cn } from "cn";

/** One set, one stroke. Always beside words, so always decorative. */
const icon = (drawing: ReactNode) =>
  function Icon({ className }: { className?: string }) {
    return (
      <svg
        viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
        className={cn("size-5 shrink-0", className)}
      >
        {drawing}
      </svg>
    );
  };

export const PortfolioIcon = icon(<><rect x="3.5" y="3.5" width="7" height="9" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="5" rx="1.5" /><rect x="13.5" y="11.5" width="7" height="9" rx="1.5" /><rect x="3.5" y="15.5" width="7" height="5" rx="1.5" /></>);
export const InvesteesIcon = icon(<><path d="M4.5 10.5v8a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-8" /><path d="M5 3.5h14l1.5 4.7a2.8 2.8 0 0 1-5.6.3 2.9 2.9 0 0 1-5.8 0 2.8 2.8 0 0 1-5.6-.3Z" /><path d="M9.5 20.5v-5h5v5" /></>);
export const MarketIcon = icon(<><path d="M3.5 3.5v15a2 2 0 0 0 2 2h15" /><path d="m7.5 14.5 3.5-4 3 2.5 5.5-6.5" /></>);
export const AuditIcon = icon(<><path d="M9 6h11.5M9 12h11.5M9 18h11.5" /><path d="M4 6h.01M4 12h.01M4 18h.01" strokeWidth="2.5" /></>);
export const SignOutIcon = icon(<><path d="M9.5 20.5h-4a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2h4" /><path d="m15.5 16.5 4.5-4.5-4.5-4.5M20 12H9.5" /></>);
export const PlusIcon = icon(<path d="M12 5v14M5 12h14" />);
export const BackIcon = icon(<path d="M19 12H5M11 6l-6 6 6 6" />);
export const AlertIcon = icon(<><path d="M10.3 4.3 2.6 17.6a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0Z" /><path d="M12 9.5v4M12 17h.01" /></>);
export const CheckIcon = icon(<path d="m5 12.5 4.5 4.5L19 7.5" />);
export const FileIcon = icon(<><path d="M13.5 3.5h-6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-10Z" /><path d="M13.5 3.5v5h5" /></>);
export const SearchIcon = icon(<><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.4-4.4" /></>);
