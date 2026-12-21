"use client";
import { PushSettings } from "./PushSettings";

import Image from "next/image";
import { useEffect, useState } from "react";
import { ArrowLeft, Check, Download, PlusSquare, RefreshCw, Share, Smartphone } from "lucide-react";

type InstallPrompt = Event & { prompt(): Promise<{ outcome: string }> };

export function useAppInstall() {
    const [installed, setInstalled] = useState(false);
    const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
    useEffect(() => {
        const mode = window.matchMedia("(display-mode: standalone)");
        const detect = () => setInstalled(mode.matches || !!(navigator as Navigator & { standalone?: boolean }).standalone);
        const capture = (event: Event) => {
            event.preventDefault();
            setPrompt(event as InstallPrompt);
        };
        const done = () => { setInstalled(true); setPrompt(null); };
        detect();
        mode.addEventListener("change", detect);
        window.addEventListener("beforeinstallprompt", capture);
        window.addEventListener("appinstalled", done);
        if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
            navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {
                // Online navigation and version checks still work without a worker.
            });
        }
        return () => {
            mode.removeEventListener("change", detect);
            window.removeEventListener("beforeinstallprompt", capture);
            window.removeEventListener("appinstalled", done);
        };
    }, []);
    return { installed, prompt, clear: () => setPrompt(null) };
}

const steps = [
    [Share, "Abrí esta página en Safari y tocá Compartir. Si no aparece, buscá la opción en el menú de los tres puntos."],
    [PlusSquare, "Elegí “Agregar a la pantalla de inicio”. Si no la ves, bajá hasta “Editar acciones”."],
    [Smartphone, "Activá “Abrir como app web” si aparece y tocá “Agregar”. Abrí OpenCreativity desde su icono."],
] as const;

export function AppPanel({ install, onBack }: { install: ReturnType<typeof useAppInstall>; onBack: () => void }) {
    const [status, setStatus] = useState<"idle" | "checking" | "latest" | "available" | "error">("idle");
    const [installError, setInstallError] = useState(false);
    async function check() {
        setStatus("checking");
        try {
            const response = await fetch("/version.json", { cache: "no-store", signal: AbortSignal.timeout(15000) });
            if (!response.ok) throw new Error();
            const { build } = await response.json();
            if (typeof build !== "string" || !build) throw new Error();
            setStatus(build === process.env.NEXT_PUBLIC_APP_BUILD ? "latest" : "available");
        } catch { setStatus("error"); }
    }
    const button = "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-bold text-[#06151c] disabled:opacity-60";
    return <main className="h-dvh overflow-y-auto bg-[#090909] text-white">
        <header className="flex h-20 items-center justify-between gap-2 border-b border-white/10 pl-20 pr-4 md:px-7">
            <h1 className="text-base font-bold tracking-tight sm:text-xl">Instalar y actualizar</h1>
            <button onClick={onBack} className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-white/15 hover:bg-white/5" aria-label="Volver al inicio"><ArrowLeft size={18} /></button>
        </header>
        <div className="mx-auto max-w-xl px-5 pt-7 pb-[max(2rem,env(safe-area-inset-bottom))] sm:pt-12">
            <div className="flex items-center gap-4">
                <Image src="/app-180.png" unoptimized alt="" width={72} height={72} className="rounded-2xl ring-1 ring-white/10" />
                <div><h2 className="text-xl font-bold tracking-tight">OpenCreativity</h2>
                    <p className="mt-1 text-xs text-white/60">Versión {process.env.NEXT_PUBLIC_APP_BUILD}</p>
                </div>
            </div>
            {install.installed ? <p className="mt-6 flex items-center gap-2 text-sm text-brand"><Check size={18} /> App instalada</p> : <>
                {install.prompt && <button className={button + " mt-6"} onClick={async () => {
                    try { await install.prompt?.prompt(); } catch { setInstallError(true); }
                    finally { install.clear(); }
                }}><Download size={17} /> Instalar en este dispositivo</button>}
                {installError && <p role="alert" className="mt-3 text-sm text-amber-200">Usá el menú de tu navegador para instalar la app.</p>}
                <h3 className="mt-8 text-lg font-semibold">Instalar en iPhone</h3>
                <ol className="mt-4 space-y-4">
                    {steps.map(([Icon, text], index) => <li key={text} className="flex gap-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><Icon size={19} /></span>
                        <p className="text-sm leading-6 text-white/75"><b className="mr-1 text-white">{index + 1}.</b> {text}</p>
                    </li>)}
                </ol>
            </>}
            <PushSettings installed={install.installed} />
            <section className="mt-7 border-t border-white/10 pt-6">
                <h3 className="font-semibold">Actualizaciones</h3>
                <p className="mt-2 mb-4 text-sm leading-6 text-white/65" role="status">
                    {status === "available" ? "Hay una versión nueva. Al actualizar, la app se volverá a abrir." :
                        status === "latest" ? "Ya tenés la última versión." :
                        status === "checking" ? "Buscando una versión nueva…" :
                        status === "error" ? "No se pudo comprobar la versión. Revisá tu conexión y volvé a intentar." :
                        "La app carga la última versión al abrirse con internet."}
                </p>
                <button className={button} disabled={status === "checking"} onClick={() => status === "available" ? window.location.reload() : void check()}>
                    <RefreshCw size={17} className={status === "checking" ? "animate-spin" : ""} />
                    {status === "available" ? "Actualizar ahora" : "Buscar actualizaciones"}
                </button>
            </section>
        </div>
    </main>;
}
