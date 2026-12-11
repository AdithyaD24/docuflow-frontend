import { forwardRef, type ReactNode } from "react";

import { Button, type ButtonProps } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface Props extends Omit<ButtonProps, "children"> {
  label: string;
  shortcut?: string;
  active?: boolean;
  side?: "top" | "right" | "bottom" | "left";
  children: ReactNode;
}

/** Accessible toolbar button: visible tooltip, aria-label and aria-pressed (spec §12). */
export const IconButton = forwardRef<HTMLButtonElement, Props>(
  ({ label, shortcut, active, side = "bottom", className, children, ...props }, ref) => (
    <Tooltip
      side={side}
      content={
        <span>
          {label}
          {shortcut ? <kbd className="ml-2 font-sans opacity-70">{shortcut}</kbd> : null}
        </span>
      }
    >
      <Button
        ref={ref}
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        aria-keyshortcuts={shortcut}
        aria-pressed={active}
        className={cn(active && "bg-primary/10 text-primary hover:bg-primary/15", className)}
        {...props}
      >
        {children}
      </Button>
    </Tooltip>
  ),
);
IconButton.displayName = "IconButton";
