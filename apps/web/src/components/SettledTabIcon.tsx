import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

/** A settled chat's project icon in gray, with a check off its corner so the logo stays readable. */
export function SettledTabIcon({ children }: { children: ReactNode }) {
  return (
    <span className="relative flex shrink-0">
      <span className="flex grayscale">{children}</span>
      <span className="absolute -right-1.5 -bottom-1.5 flex size-2.5 items-center justify-center rounded-full bg-muted-foreground text-background ring-1 ring-background">
        <CheckIcon aria-hidden className="size-2" strokeWidth={4} />
      </span>
    </span>
  );
}
