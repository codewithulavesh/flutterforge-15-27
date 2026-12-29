import * as React from "react";
import { cn } from "@/utils/cn";

type TraceStatus = "pending" | "done" | "running" | "error" | undefined;

type TraceCollapsibleContextValue = {
  open: boolean;
  toggle: () => void;
};

const TraceCollapsibleContext =
  React.createContext<TraceCollapsibleContextValue | null>(null);

function useTraceCollapsible() {
  return React.useContext(TraceCollapsibleContext);
}

export type TraceProps = React.HTMLAttributes<HTMLDivElement>;

export function Trace({ className, children, ...props }: TraceProps) {
  return (
    <div
      className={cn(
        "ff-trace relative flex min-w-0 w-full flex-col before:absolute before:bottom-3 before:left-[11px] before:top-3 before:w-px before:bg-border before:content-['']",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export type TraceLineProps = React.HTMLAttributes<HTMLDivElement> & {
  status?: TraceStatus;
};

export function TraceLine({
  status,
  className,
  children,
  ...props
}: TraceLineProps) {
  return (
    <div
      data-status={status ?? "done"}
      className={cn(
        "ff-trace-line relative flex min-h-[26px] items-start gap-2 py-1 text-[13px] leading-5",
        status === "running"
          ? "text-foreground"
          : status === "error"
            ? "text-destructive"
            : "text-muted-foreground",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export type TraceIconProps = React.HTMLAttributes<HTMLSpanElement>;

export function TraceIcon({ className, children, ...props }: TraceIconProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "ff-trace-icon relative z-[1] flex size-[22px] shrink-0 items-center justify-center rounded-full bg-background [&_svg]:size-3.5",
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}

export type TraceTitleProps = React.HTMLAttributes<HTMLSpanElement>;

export function TraceTitle({ className, children, ...props }: TraceTitleProps) {
  return (
    <span
      className={cn("min-w-0 flex-1 break-words pt-px [overflow-wrap:anywhere]", className)}
      {...props}
    >
      {children}
    </span>
  );
}

export type TraceDescriptionProps = React.HTMLAttributes<HTMLSpanElement>;

export function TraceDescription({ className, children, ...props }: TraceDescriptionProps) {
  return (
    <span
      className={cn("ff-trace-description ml-2 shrink-0 text-xs text-muted-foreground tabular-nums", className)}
      {...props}
    >
      {children}
    </span>
  );
}

export type TraceCollapsibleProps = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  children?: React.ReactNode;
};

export function TraceCollapsible({
  open,
  defaultOpen = false,
  onOpenChange,
  className,
  children,
}: TraceCollapsibleProps) {
  const [uncontrolled, setUncontrolled] = React.useState(defaultOpen);
  const controlled = open !== undefined;
  const current = controlled ? open : uncontrolled;

  const toggle = React.useCallback(() => {
    const next = !current;
    if (!controlled) setUncontrolled(next);
    onOpenChange?.(next);
  }, [controlled, current, onOpenChange]);

  const value = React.useMemo(
    () => ({ open: current, toggle }),
    [current, toggle]
  );

  return (
    <TraceCollapsibleContext.Provider value={value}>
      <div className={cn("relative", className)}>{children}</div>
    </TraceCollapsibleContext.Provider>
  );
}

export type TraceCollapsibleTriggerProps =
  React.ButtonHTMLAttributes<HTMLButtonElement>;

export function TraceCollapsibleTrigger({
  className,
  onClick,
  children,
  ...props
}: TraceCollapsibleTriggerProps) {
  const context = useTraceCollapsible();

  return (
    <button
      type="button"
      aria-expanded={context?.open ?? false}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) context?.toggle();
      }}
      className={cn(
        "ff-trace-trigger block w-full cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export type TraceCollapsibleContentProps = React.HTMLAttributes<HTMLDivElement> & {
  keepMounted?: boolean;
};

export function TraceCollapsibleContent({
  keepMounted = false,
  className,
  children,
  ...props
}: TraceCollapsibleContentProps) {
  const context = useTraceCollapsible();
  const open = context?.open ?? false;

  if (!keepMounted && !open) return null;

  return (
    <div
      aria-hidden={!open}
      className={cn(
        "grid transition-[grid-template-rows,opacity] duration-150 ease-out",
        open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        className
      )}
      {...props}
    >
      <div className="min-h-0 overflow-hidden">
        <div className={cn(!open && "invisible")}>{children}</div>
      </div>
    </div>
  );
}
