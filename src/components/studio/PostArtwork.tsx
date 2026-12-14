"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FileArchive, Loader2 } from "lucide-react";
import { ensureEditorFont } from "@/lib/editor-renderer";
import { brandLogoAssetIds } from "@/social/brand";
import { channels, type PostDraft, type PostStyle } from "@/social/post";

async function load(url: string) {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
}

function lines(ctx: CanvasRenderingContext2D, text: string, width: number) {
    const rows: string[] = [];
    let row = "";
    for (const word of text.trim().split(/\s+/)) {
        const next = row ? row + " " + word : word;
        if (row && ctx.measureText(next).width > width) {
            rows.push(row);
            row = "";
        }
        row = row ? row + " " + word : word;
    }
    if (row) rows.push(row);
    return rows;
}

async function draw(
    d: PostDraft,
    brand: PostStyle | undefined,
    url: string,
    image: HTMLImageElement | null,
    logo: HTMLImageElement | null,
) {
    const canvas = document.createElement("canvas");
    const factor = d.ratio === "1:1" ? 1 : d.ratio === "9:16" ? 16 / 9 : 5 / 4;
    const width = (canvas.width = Math.max(
        1080,
        Math.min(4096, image ? Math.min(image.width, image.height / factor) : 1080),
    ));
    canvas.height = Math.round(width * factor);
    const ctx = canvas.getContext("2d")!;
    ctx.scale(width / 1080, width / 1080);
    const h = factor * 1080;
    const idea = d.ideas[d.selected];
    const accent = brand?.accentColor || "#10ccf2";
    if (brand)
        await Promise.all(
            [brand.headingFont, brand.bodyFont].filter(Boolean).map((fontFamily) =>
                ensureEditorFont({
                    id: "post",
                    fontFamily,
                    fontWeight: 700,
                    fontSize: 64,
                    x: 0,
                    y: 0,
                    text: "",
                    color: "#ffffff",
                    align: "left",
                    visible: true,
                }),
            ),
        );
    if (image && url) {
        const scale = Math.max(1080 / image.width, h / image.height);
        const w = image.width * scale,
            height = image.height * scale;
        ctx.drawImage(image, (1080 - w) / 2, (h - height) / 2, w, height);
    } else {
        ctx.fillStyle = "#06131b";
        ctx.fillRect(0, 0, 1080, h);
        ctx.save();
        ctx.translate(960, h * 0.32);
        ctx.rotate(-0.46);
        for (let i = 0; i < 3; i++) {
            const gradient = ctx.createLinearGradient(-380, 0, 330, 420);
            gradient.addColorStop(0, accent);
            gradient.addColorStop(1, "#08212b");
            ctx.fillStyle = gradient;
            ctx.globalAlpha = 0.7;
            ctx.beginPath();
            ctx.roundRect(-430 + i * 105, -290 + i * 128, 720, 500, 92);
            ctx.fill();
        }
        ctx.restore();
    }
    const shade = ctx.createLinearGradient(0, h * 0.21, 0, h);
    shade.addColorStop(0, "#00000000");
    shade.addColorStop(0.58, "#000000b8");
    shade.addColorStop(1, "#000000e8");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 1080, h);
    if (logo) {
        const scale = Math.min(250 / logo.width, 124 / logo.height);
        ctx.drawImage(logo, 72, 70, logo.width * scale, logo.height * scale);
    } else if (brand) {
        ctx.font = "bold 36px sans-serif";
        ctx.fillStyle = "#fff";
        ctx.shadowColor = "#000";
        ctx.shadowBlur = 12;
        ctx.fillText(brand.name, 72, 104, 855);
        ctx.shadowBlur = 0;
    }
    const family = (name?: string) =>
        name ? "'" + name.replace(/['"\\]/g, "") + "',sans-serif" : "system-ui,sans-serif";
    let y = h - (d.ratio === "9:16" ? 242 : 80);
    if (idea.cta.trim()) {
        ctx.font = "bold 36px " + family(brand?.bodyFont);
        const w = Math.min(930, ctx.measureText(idea.cta).width + 86);
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.roundRect(72, y - 96, w, 96, 48);
        ctx.fill();
        const rgb = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
        ctx.fillStyle = rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114 > 148 ? "#051017" : "#fff";
        ctx.fillText(idea.cta, 115, y - 36, w - 86);
        y -= 135;
    }
    function block(text: string, size: number, weight: number, font: string | undefined, maxRows: number) {
        if (!text.trim()) return;
        let rows: string[];
        do {
            ctx.font = weight + " " + size + "px " + family(font);
            rows = lines(ctx, text, 930);
            if (rows.length <= maxRows || size < 32) break;
            size -= 3;
        } while (true);
        const gap = size * 1.15;
        y -= rows.length * gap;
        ctx.fillStyle = "#fff";
        ctx.shadowColor = "#000a";
        ctx.shadowBlur = 12;
        rows.forEach((row, i) => ctx.fillText(row, 72, y + gap * i + size * 0.87, 930));
        y -= 24;
    }
    block(idea.subtitle, 42, brand?.bodyFontWeight || 500, brand?.bodyFont, 3);
    block(idea.headline || "Tu titular aquí", 100, brand?.headingFontWeight || 800, brand?.headingFont, 4);
    ctx.shadowBlur = 0;
    ctx.fillStyle = accent;
    ctx.fillRect(72, y - 8, 98, 9);
    return canvas;
}

export function PostArtwork({
    draft,
    brand,
    url,
    onReady,
}: {
    draft: PostDraft;
    brand?: PostStyle;
    url: string;
    onReady: (draft?: PostDraft) => void;
}) {
    const ref = useRef<HTMLCanvasElement>(null);
    const [ready, setReady] = useState<PostDraft>();
    const [error, setError] = useState(false);
    const [downloading, setDownloading] = useState(false);
    const [downloadError, setDownloadError] = useState(false);
    const logo = brand && brandLogoAssetIds(brand)[0];
    const lastRender = useRef("");
    const assets = useRef<{ key: string; value: Promise<[HTMLImageElement | null, HTMLImageElement | null]> } | null>(
        null,
    );
    useEffect(() => {
        let active = true;
        const key = JSON.stringify([url, logo]);
        const { headline, subtitle, cta } = draft.ideas[draft.selected];
        const signature = JSON.stringify([key, draft.ratio, headline, subtitle, cta, brand]);
        if (assets.current?.key !== key)
            assets.current = {
                key,
                value: Promise.all([url ? load(url) : null, logo ? load("/api/workflows/assets/" + logo) : null]),
            };
        assets.current.value
            .then(([image, mark]) => {
                if (!active) return;
                // Changing a caption or typing in the chat does not change the artwork.
                if (signature === lastRender.current) {
                    setReady(draft);
                    onReady(draft);
                    setError(false);
                    return;
                }
                return draw(draft, brand, url, image, mark);
            })
            .then((canvas) => {
                if (!active || !ref.current || !canvas) return;
                ref.current.width = canvas.width;
                ref.current.height = canvas.height;
                ref.current.getContext("2d")!.drawImage(canvas, 0, 0);
                lastRender.current = signature;
                setReady(draft);
                onReady(draft);
                setError(false);
            })
            .catch(() => {
                if (active) {
                    assets.current = null;
                    onReady(undefined);
                    setError(true);
                }
            });
        return () => {
            active = false;
        };
    }, [draft, url, brand, logo, onReady]);
    const idea = draft.ideas[draft.selected];
    const disabled = downloading || (!url && !draft.template) || ready !== draft || !idea.headline.trim();
    async function download(bundle: boolean) {
        if (!ref.current || disabled) return;
        const canvas = ref.current;
        setDownloading(true);
        setDownloadError(false);
        try {
            const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
            if (!png) throw new Error("PNG");
            let file = png;
            if (bundle) {
                const { strToU8, zipSync } = await import("fflate");
                const files: Record<string, Uint8Array> = { "diseno.png": new Uint8Array(await png.arrayBuffer()) };
                for (const channel of channels) {
                    if (idea.captions[channel].trim()) files[channel + ".txt"] = strToU8(idea.captions[channel]);
                }
                file = new Blob([new Uint8Array(zipSync(files, { level: 0 }))], { type: "application/zip" });
            }
            const a = document.createElement("a");
            a.href = URL.createObjectURL(file);
            a.download = (draft.name || "OpenCreativity") + "-" + draft.channel + (bundle ? ".zip" : ".png");
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        } catch {
            setDownloadError(true);
        } finally {
            setDownloading(false);
        }
    }
    return (
        <div className="min-w-0">
            <canvas
                ref={ref}
                aria-label="Vista previa del posteo"
                className="mx-auto block max-h-[54dvh] w-auto max-w-full rounded-2xl border border-white/10 bg-[#06131b]"
            />
            {error ? (
                <p role="alert" className="mt-2 text-xs text-amber-300">
                    No se pudo cargar el fondo o el logo. Revisa los archivos.
                </p>
            ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                    <button
                        className="post-btn flex-1"
                        type="button"
                        onClick={() => void download(false)}
                        disabled={disabled}
                    >
                        {ready !== draft ? <Loader2 className="animate-spin" size={16} /> : <Download size={16} />}{" "}
                        Descargar diseño
                    </button>
                    <button
                        className="post-btn flex-1"
                        type="button"
                        title="Diseño y textos por red"
                        onClick={() => void download(true)}
                        disabled={disabled || !channels.some((channel) => idea.captions[channel].trim())}
                    >
                        <FileArchive size={16} /> ZIP con textos
                    </button>
                    {downloadError && (
                        <p className="text-sm text-amber-200" role="alert">
                            No se pudo descargar. Inténtalo de nuevo.
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}
