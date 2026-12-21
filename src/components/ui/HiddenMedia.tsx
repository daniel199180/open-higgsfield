"use client";

import { useState, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";

export function HiddenMedia({ hidden, children, className = "", compact = false }: { hidden?: boolean; compact?: boolean; children: ReactNode; className?: string }) {
    const [visible, setVisible] = useState(false);
    if (!hidden) return <>{children}</>;
    return <div className={`relative ${className}`}>
        {visible ? children : compact ? <div className="grid h-full place-items-center bg-[#191919] text-white/50"><EyeOff size={20} aria-label="Contenido oculto" /></div> : <div className="grid h-full min-h-24 w-full place-items-center rounded-xl border border-white/10 bg-[#191919] p-4 text-center text-xs text-white/60"><div><EyeOff className="mx-auto mb-2 h-5 w-5" />Contenido oculto<br />OpenUncensored</div></div>}
        <button type="button" onClick={(event) => { event.stopPropagation(); setVisible(value => !value); }} aria-label={visible ? "Ocultar contenido" : "Ver contenido"} className="absolute right-2 top-2 z-20 inline-flex items-center gap-1 rounded-lg border border-white/20 bg-black/90 px-2 py-1.5 text-xs font-semibold text-white hover:bg-[#333]">{visible ? <EyeOff size={14} /> : <Eye size={14} />}{visible ? "Ocultar" : "Ver"}</button>
    </div>;
}
