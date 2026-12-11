"use client";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

interface PillPopoverProps {
    trigger: React.ReactNode;
    children: React.ReactNode;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    width?: string;
    contentClassName?: string;
}

export function PillPopover({
    trigger,
    children,
    open,
    onOpenChange,
    width = "w-64",
    contentClassName,
}: PillPopoverProps) {
    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <PopoverTrigger
                type="button"
                className={cn(
                    "inline-flex h-9 max-w-full items-center gap-1.5 rounded-[14px] border px-3 text-xs font-extrabold text-foreground transition-colors [&>span]:truncate [&>svg]:shrink-0",
                    open ? "border-white/[.14] bg-white/[.08]" : "border-white/[.08] bg-white/[.04] hover:border-white/[.14]",
                )}
            >
                {trigger}
            </PopoverTrigger>
            <PopoverContent
                side="top"
                align="start"
                sideOffset={8}
                className={cn(
                    "block max-h-[min(80dvh,var(--available-height))] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-[22px] border border-white/[.08] bg-[#101010] p-3 text-foreground shadow-2xl",
                    width,
                    contentClassName,
                )}
            >
                {children}
            </PopoverContent>
        </Popover>
    );
}
