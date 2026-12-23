"use client";

import { useState, type ReactNode } from "react";
import { MediaFolderButton } from "./MediaFolderButton";

// Inside a workflow or post, require an explicit folder action before mounting the media.
export function HiddenMedia({ hidden, children, className = "" }: { hidden?: boolean; children: ReactNode; className?: string }) {
    const [open, setOpen] = useState(false);
    if (!hidden) return <>{children}</>;
    return <div className={`space-y-2 ${className}`}>
        <MediaFolderButton open={open} onChange={setOpen} />
        {open && children}
    </div>;
}
