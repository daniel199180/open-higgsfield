"use client";
/* eslint-disable @next/next/no-img-element -- authenticated thumbnails */
import { OPEN_UNCENSORED } from "@/lib/media-folder";
import { useEffect, useRef, useState, type RefObject } from "react";
import useSWR from "swr";
import {
    ArrowLeft,
    Check,
    Copy,
    History,
    ImagePlus,
    Loader2,
    PanelsTopLeft,
    Plus,
    Save,
    Send,
    Sparkles,
    X,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ModelDialog } from "@/components/command-bar/ModelDialog";
import { GenerationPrice } from "./GenerationPrice";
import { GalleryImagePicker } from "./GalleryImagePicker";
import { MediaFolderButton } from "@/components/ui/MediaFolderButton";
import { HiddenMedia } from "@/components/ui/HiddenMedia";
import { ChatMarkdown } from "./ChatMarkdown";
import { PostArtwork } from "./PostArtwork";
import { imageOutputRatios, providerImageAspect, withImageQuality } from "@/models/capabilities/image-helpers";
import { hasActiveModelApi } from "@/lib/model-availability";
import { brandForGeneration } from "@/social/visual-references";
import {
    backgroundKey,
    blankDraft,
    blankProfile,
    channels,
    incompatiblePostModel,
    statuses,
    type PostDraft,
    type PostIdea,
    type PostRow,
    type PostView,
    type Profile,
} from "@/social/post";
import type { BrandSystem } from "@/social/types";
import type { ImageModelCapability } from "@/models/capabilities/image";
import type { TextModel } from "@/chat/types";
import type { CompanyFolder } from "@/library/types";
import "./posts.css";

export type PostSeed = { prompt: string; textModel: string; image?: File };
type Guard = RefObject<(() => boolean) | null>;
type Props = { seed?: PostSeed; guard: Guard };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(path, { cache: "no-store", ...init });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new Error(data?.error || "No se pudo completar la operación. Revisa la conexión.");
    return data;
}
function updateUrl(id?: string) {
    const url = new URL(location.href);
    if (id) url.searchParams.set("post", id);
    else url.searchParams.delete("post");
    window.history.replaceState(null, "", url);
}
const currentPostId = () => new URLSearchParams(location.search).get("post") || "";
const swrOptions = { revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false };
const niceError = (error: unknown) => (error instanceof Error ? error.message : "No se pudo completar la operación.");

export function PostsStudio({ seed, guard }: Props) {
    const [id, setId] = useState(() => (seed ? "new" : currentPostId()));
    const [initial, setInitial] = useState(seed);
    const [special, setSpecial] = useState(false);
    const [filter, setFilter] = useState("");
    const [query, setQuery] = useState("");
    const brands = useSWR<{ brands: BrandSystem[] }>("/api/social?includeAssets=0", request, swrOptions);
    const companies = useSWR<{ companies: CompanyFolder[] }>("/api/companies", request, swrOptions);
    const listUrl = special ? `/api/posts?folder=${OPEN_UNCENSORED}` : "/api/posts";
    const list = useSWR<{ posts: PostRow[] }>(!id ? listUrl : null, request, {
        ...swrOptions,
        refreshInterval: (data) => (data?.posts.some((p) => p.status === "generating") ? 4000 : 0),
    });
    const detail = useSWR<{ post: PostView }>(
        id && id !== "new" ? "/api/posts?id=" + encodeURIComponent(id) : null,
        request,
        { ...swrOptions },
    );
    const brandList = brands.data?.brands ?? [];
    const companyList = companies.data?.companies ?? [];
    const open = (target: string) => {
        setInitial(undefined);
        setId(target);
        updateUrl(target);
    };
    const available = list.data?.posts || [];
    const rows = available.filter(
        (p) =>
            (!filter || p.status === filter) &&
            [
                p.name,
                p.channel,
                brandList.find((b) => b.id === p.brandId)?.name,
                companyList.find((c) => c.id === p.companyId)?.name,
            ]
                .join(" ")
                .toLowerCase()
                .includes(query.trim().toLowerCase()),
    );
    if (id)
        return (
            <div className="posts">
                {detail.error || brands.error || companies.error ? (
                    <div className="p-20">
                        <button className="post-btn" onClick={() => open("")}>
                            Volver
                        </button>
                        <p role="alert">No se pudo abrir el posteo. Revisa la conexión.</p>
                    </div>
                ) : (id !== "new" && (!detail.data || detail.isValidating)) ||
                  brands.isLoading ||
                  companies.isLoading ? (
                    <div className="grid h-full place-items-center">Cargando posteo…</div>
                ) : (
                    <Composer
                        key={id}
                        initial={id === "new" ? undefined : detail.data?.post}
                        seed={initial}
                        guard={guard}
                        brands={brandList}
                        companies={companyList}
                        onBack={() => open("")}
                    />
                )}
            </div>
        );
    return (
        <div className="posts overflow-y-auto">
            <header className="post-top">
                <h1 className="text-xl font-bold tracking-tight">Posteos</h1>
                <button className="post-btn main" onClick={() => open("new")}>
                    <Plus size={17} />
                    Crear posteo
                </button>
            </header>
            <main className="mx-auto max-w-7xl px-5 py-8 sm:px-9">
                <div className="mb-6 flex flex-wrap gap-3">
                    <MediaFolderButton open={special} onChange={setSpecial} />
                    <input
                        type="search"
                        aria-label="Buscar posteos"
                        className="post-input min-w-0 flex-1 basis-52"
                        placeholder="Buscar por nombre, empresa o marca…"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                    <select
                        className="post-input"
                        aria-label="Estado"
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                    >
                        <option value="">Todos los estados</option>
                        {Object.entries(statuses).map(([key, value]) => (
                            <option key={key} value={key}>
                                {value}
                            </option>
                        ))}
                    </select>
                </div>
                {list.error ? (
                    <p role="alert">
                        No se pudieron cargar los posteos.{" "}
                        <button className="text-brand" onClick={() => void list.mutate()}>
                            Reintentar
                        </button>
                    </p>
                ) : list.isLoading ? (
                    "Cargando…"
                ) : rows.length ? (
                    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {rows.map((row) => (
                            <button
                                key={row.id}
                                onClick={() => open(row.id)}
                                className="min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-[#131516] text-left hover:border-brand"
                            >
                                <div className="grid aspect-[5/3] place-items-center overflow-hidden bg-[#0a232c] text-brand">
                                    {row.imageUrl ? (
                                        <img
                                            src={
                                                row.imageUrl.includes("preview=")
                                                    ? row.imageUrl
                                                    : row.imageUrl + "&preview=gallery"
                                            }
                                            className="h-full min-h-0 w-full object-cover"
                                            alt=""
                                            loading="lazy"
                                        />
                                    ) : (
                                        <PanelsTopLeft size={36} />
                                    )}
                                </div>
                                <div className="p-4">
                                    <div className="post-label">
                                        {statuses[row.status]} · {row.channel}
                                    </div>
                                    <h3 className="my-2 truncate font-semibold">{row.name}</h3>
                                    <p className="truncate text-xs text-white/55">
                                        {[
                                            companyList.find((c) => c.id === row.companyId)?.name,
                                            brandList.find((b) => b.id === row.brandId)?.name,
                                            new Date(row.updatedAt).toLocaleDateString("es"),
                                        ]
                                            .filter(Boolean)
                                            .join(" · ")}
                                    </p>
                                </div>
                            </button>
                        ))}
                    </div>
                ) : (
                    <div className="mx-auto mt-[10vh] max-w-md text-center">
                        <Sparkles size={34} className="mx-auto mb-5 text-brand" />
                        <h2 className="text-2xl font-bold">
                            {available.length ? "Sin coincidencias" : "Tu primera publicación"}
                        </h2>
                        <p className="mt-3 text-sm text-white/60">
                            {available.length
                                ? "Cambia la búsqueda o el estado."
                                : "Parte de una idea o una foto. Elige un enfoque y prepara el arte y los textos de tu marca."}
                        </p>
                        <button className="post-btn main mt-6" onClick={() => open("new")}>
                            Nuevo posteo
                        </button>
                    </div>
                )}
            </main>
        </div>
    );
}

function Composer({
    initial,
    seed,
    guard,
    brands,
    companies,
    onBack,
}: Props & { initial?: PostView; brands: BrandSystem[]; companies: CompanyFolder[]; onBack: () => void }) {
    const [id] = useState(() => initial?.id || crypto.randomUUID());
    const [post, setPost] = useState(initial);
    const [draft, setDraft] = useState(
        () => initial?.draft || { ...blankDraft(seed?.textModel), brief: seed?.prompt || "" },
    );
    const prompt = draft.brief;
    const [rendered, setRendered] = useState<PostDraft>();
    const [busy, setBusy] = useState("");
    const lock = useRef(false);
    const mounted = useRef(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [tab, setTab] = useState<"chat" | "design">(initial?.approved ? "design" : "chat");
    const [dialog, setDialog] = useState<"generate" | "history" | "approve" | "restore" | null>(null);
    const [target, setTarget] = useState(0);
    const [remember, setRemember] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    const chatEnd = useRef<HTMLDivElement>(null);
    const { data: catalog } = useSWR<{ models: ImageModelCapability[] }>(
        "/api/catalog?mediaType=image",
        request,
        swrOptions,
    );
    const { data: texts } = useSWR<{ models: TextModel[] }>("/api/chat/models", request, swrOptions);
    const models = (catalog?.models || []).filter(hasActiveModelApi);
    const textModels = texts?.models || [];
    const model = models.find((m) => m.id === draft.imageModel);
    const textModel = draft.textModel ? textModels.find((m) => m.id === draft.textModel) : textModels[0];
    const brand = brands.find((b) => b.id === draft.brandId);
    const idea = draft.ideas[draft.selected];
    const brandImages = !!brand && !!brandForGeneration(brand, "post", "promotional").references?.length;
    const reason = model ? incompatiblePostModel(model, draft, brandImages) : undefined;
    const ratios = model ? imageOutputRatios(model).map(([r]) => r) : [];
    const running = post?.status === "generating";
    const disabled = !!busy || running;
    const dirty = post ? draft !== post.draft : JSON.stringify(draft) !== JSON.stringify(blankDraft(seed?.textModel));
    const background = post && backgroundKey(post.draft) === backgroundKey(draft) ? post.imageUrl : undefined;
    const url = background || (draft.assetId ? "/api/workflows/assets/" + draft.assetId : "");
    const currentStatus = dirty ? "Sin guardar" : post ? statuses[post.status] : "Borrador";
    const quality = model && withImageQuality(model, {}).quality;
    const postUrl = "/api/posts?id=" + id;
    function patch(fields: Partial<PostDraft>) {
        setDraft((d) => ({ ...d, ...fields }));
        setNotice("");
    }
    function changeIdea(fields: Partial<PostIdea>) {
        patch({ ideas: draft.ideas.map((item, i) => (i === draft.selected ? { ...item, ...fields } : item)) });
    }
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    useEffect(() => {
        const shouldWarn = dirty || !!busy;
        guard.current = () => !shouldWarn || window.confirm("Hay cambios o tareas pendientes. ¿Salir del posteo?");
        const warn = (event: BeforeUnloadEvent) => {
            if (shouldWarn) {
                event.preventDefault();
                event.returnValue = true;
            }
        };
        window.addEventListener("beforeunload", warn);
        return () => {
            guard.current = null;
            window.removeEventListener("beforeunload", warn);
        };
    }, [guard, dirty, busy]);
    useEffect(() => {
        if (!running) return;
        let live = true;
        const timer = setInterval(() => {
            void request<{ post: PostView }>(postUrl)
                .then(({ post: p }) => {
                    if (live && p.status !== "generating") {
                        setPost(p);
                        setDraft(p.draft);
                        setError("");
                    }
                })
                .catch(() => {
                    if (live) setError("Esperando conexión para verificar el resultado…");
                });
        }, 3500);
        return () => {
            live = false;
            clearInterval(timer);
        };
    }, [running, postUrl]);
    useEffect(() => {
        chatEnd.current?.scrollIntoView({ block: "nearest" });
    }, [post?.messages.length]);

    async function run(label: string, action: () => Promise<void>) {
        if (lock.current) return;
        lock.current = true;
        setBusy(label);
        setError("");
        setNotice("");
        try {
            await action();
        } catch (e) {
            setError(niceError(e));
        } finally {
            setBusy("");
            lock.current = false;
        }
    }
    function upload(body: File | { galleryImageId: string }) {
        return run("Subiendo imagen", async () => {
            const options =
                body instanceof File
                    ? { body }
                    : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
            const data = await request<{ asset: { id: string } }>("/api/workflows/assets", {
                method: "POST",
                ...options,
            });
            patch({ assetId: data.asset.id, template: false });
        });
    }
    useEffect(() => {
        if (!seed?.image) return;
        const timer = setTimeout(() => void upload(seed.image!), 0);
        return () => clearTimeout(timer);
        // The initial file belongs to this composer instance only.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [seed]);
    async function selectOwner(companyId: string, brandId: string) {
        await run("Cargando perfil", async () => {
            const { profile } = await request<{ profile?: Profile }>(
                "/api/posts?profile=1&company=" + companyId + "&brand=" + brandId,
            );
            patch({ companyId, brandId, profile: profile || blankProfile });
            setRemember(false);
        });
    }
    async function command(action: string, revision: number, fields: Record<string, unknown> = {}) {
        const result = await request<{ post: PostView }>("/api/posts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, revision, action, ...fields }),
        });
        setPost(result.post);
        setDraft(result.post.draft);
        if (mounted.current) updateUrl(id);
        return result.post;
    }
    function execute(action: "save" | "suggest" | "generate" | "restore" | "approve" | "reset-background") {
        const labels = {
            save: "Guardando",
            suggest: "Preparando propuestas",
            generate: "Generando fondo",
            restore: "Restaurando",
            approve: "Aprobando",
            "reset-background": "Actualizando fondo",
        };
        setDialog(null);
        return run(labels[action], async () => {
            let saved = post;
            if (
                action !== "restore" &&
                (!saved || dirty || remember || (action === "suggest" && textModel?.id !== draft.textModel))
            ) {
                const name = (draft.name.trim() || idea.headline.trim() || prompt.trim() || "Nuevo posteo").slice(
                    0,
                    100,
                );
                saved = await command("save", post?.revision || 0, {
                    draft: { ...draft, name, textModel: textModel?.id || draft.textModel },
                    remember,
                });
                setRemember(false);
            }
            if (!saved) return;
            if (!mounted.current) return;
            if (action === "save") {
                setNotice("Posteo guardado");
                return;
            }
            const result = await command(
                action,
                saved.revision,
                action === "suggest"
                    ? { request: prompt.trim() }
                    : action === "generate"
                      ? { confirmed: true }
                      : action === "restore"
                        ? { target }
                        : {},
            );
            if (action === "suggest") {
                setTab("chat");
            } else setTab("design");
            if (result.status === "approved") setNotice("Posteo aprobado");
        });
    }
    function chooseImageModel(imageModel: string) {
        const next = models.find((m) => m.id === imageModel);
        if (!next) return;
        const supported = imageOutputRatios(next);
        patch({ imageModel, ratio: supported.some(([r]) => r === draft.ratio) ? draft.ratio : "4:5" });
    }
    const price = model && (
        <GenerationPrice
            model={model}
            aspectRatio={providerImageAspect(model, draft.ratio)}
            resolution={model.size_ui?.default_resolution}
            quality={String(quality || "")}
        />
    );
    const controls = (
        <div className="flex flex-wrap gap-2">
            <ModelDialog
                media="imagen"
                label="Modelo de imagen"
                placeholder="Elegir modelo de imagen"
                selectedId={draft.imageModel}
                disabled={disabled}
                models={models}
                onSelect={chooseImageModel}
                incompatible={(item) => {
                    const m = models.find((m) => m.id === item.id);
                    return m && incompatiblePostModel(m, { ...draft, ratio: "4:5" }, brandImages);
                }}
            />
            <button
                className="post-btn main"
                disabled={disabled || !model || !!reason || !idea.visual.trim()}
                onClick={() => setDialog("generate")}
            >
                <Sparkles size={15} />
                Generar fondo
            </button>
        </div>
    );

    return (
        <div className="flex h-full flex-col">
            <header className="post-top">
                <button
                    onClick={() => {
                        if (guard.current?.() !== false) onBack();
                    }}
                    className="post-btn"
                    title="Volver a Posteos"
                    aria-label="Volver a Posteos"
                >
                    <ArrowLeft size={17} />
                </button>
                <div className="min-w-0 flex-1">
                    <input
                        className="w-full truncate bg-transparent text-base font-semibold outline-none"
                        aria-label="Nombre del posteo"
                        placeholder="Nuevo posteo"
                        value={draft.name}
                        maxLength={100}
                        disabled={disabled}
                        onChange={(e) => patch({ name: e.target.value })}
                    />
                    <div className="truncate text-xs text-brand">{busy || currentStatus}</div>
                </div>
                <button
                    className="post-btn"
                    disabled={!post?.history.length || disabled}
                    onClick={() => setDialog("history")}
                    aria-label="Versiones"
                    title="Versiones"
                >
                    <History size={17} />
                    <span className="hidden sm:inline">Versiones</span>
                </button>
                <button
                    className="post-btn main"
                    disabled={disabled || (!dirty && !!post && !remember)}
                    onClick={() => void execute("save")}
                    aria-label="Guardar posteo"
                >
                    <Save size={16} />
                    <span className="hidden sm:inline">Guardar</span>
                </button>
            </header>
            <div className="post-tabs">
                <button aria-pressed={tab === "chat"} onClick={() => setTab("chat")}>
                    Conversación
                </button>
                <button aria-pressed={tab === "design"} onClick={() => setTab("design")}>
                    Diseño y textos
                </button>
            </div>
            {(error || notice || post?.error || disabled) && (
                <div
                    role="status"
                    className={
                        "flex items-center gap-2 px-5 py-2 text-xs " +
                        (error || post?.error ? "bg-amber-400/10 text-amber-200" : "bg-brand/10 text-brand")
                    }
                >
                    {disabled && <Loader2 className="animate-spin" size={15} />}
                    {error ||
                        busy ||
                        (running
                            ? "El fondo se está generando. Puedes volver a la biblioteca."
                            : post?.error || notice)}
                    {post?.error && !disabled && (
                        <button className="underline" onClick={() => void execute("reset-background")}>
                            Descartar error
                        </button>
                    )}
                </div>
            )}
            <main className="post-layout">
                <div className="post-chat" data-active={tab === "chat"}>
                    <div className="post-scroll">
                        <p className="post-label">Asistente creativo</p>
                        <h2 className="mt-2 text-xl font-semibold tracking-tight">¿Qué quieres comunicar?</h2>
                        <fieldset disabled={disabled} className="my-4 space-y-3">
                            <div className="grid grid-cols-2 gap-2">
                                <label>
                                    Empresa
                                    <select
                                        className="post-input w-full"
                                        value={draft.companyId}
                                        disabled={!!post}
                                        onChange={(e) => void selectOwner(e.target.value, "")}
                                    >
                                        <option value="">Sin empresa</option>
                                        {companies.map((c) => (
                                            <option key={c.id} value={c.id}>
                                                {c.name}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <label>
                                    Marca
                                    <select
                                        className="post-input w-full"
                                        value={draft.brandId}
                                        disabled={!!post}
                                        onChange={(e) => void selectOwner(draft.companyId, e.target.value)}
                                    >
                                        <option value="">Sin marca</option>
                                        {brands.map((b) => (
                                            <option key={b.id} value={b.id}>
                                                {b.name}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            </div>
                            {brand && (
                                <div className="flex items-center gap-2 text-xs text-white/60">
                                    {[brand.primaryColor, brand.secondaryColor, brand.accentColor].map((c, i) => (
                                        <span
                                            key={i}
                                            className="size-4 rounded-full border border-white/15"
                                            style={{ backgroundColor: c }}
                                        />
                                    ))}
                                    <span className="truncate">
                                        {brand.headingFont} · {brand.bodyFont}
                                    </span>
                                </div>
                            )}
                            <details className="rounded-xl border border-white/10 bg-white/[.02] p-3">
                                <summary className="cursor-pointer text-sm font-semibold">Perfil comercial</summary>
                                {(["audience", "offer", "contact", "rules"] as const).map((key, i) => (
                                    <label key={key} className="mt-3">
                                        {
                                            [
                                                "Público",
                                                "Oferta y precio confirmados",
                                                "Contacto",
                                                "Tono y restricciones",
                                            ][i]
                                        }
                                        <textarea
                                            className="post-input w-full"
                                            maxLength={[350, 600, 200, 500][i]}
                                            rows={2}
                                            value={draft.profile[key]}
                                            onChange={(e) =>
                                                patch({ profile: { ...draft.profile, [key]: e.target.value } })
                                            }
                                        />
                                    </label>
                                ))}
                                {(draft.brandId || draft.companyId) && (
                                    <label className="mt-2">
                                        <input
                                            type="checkbox"
                                            checked={remember}
                                            onChange={(e) => setRemember(e.target.checked)}
                                        />{" "}
                                        Recordar para esta empresa y marca al guardar
                                    </label>
                                )}
                            </details>
                            <div className="grid grid-cols-2 gap-2">
                                <input
                                    hidden
                                    type="file"
                                    ref={input}
                                    accept="image/png,image/jpeg,image/webp,image/avif"
                                    onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (file) void upload(file);
                                        e.target.value = "";
                                    }}
                                />
                                <button className="post-btn" onClick={() => input.current?.click()}>
                                    <ImagePlus size={16} />
                                    Subir foto
                                </button>
                                <GalleryImagePicker
                                    contained
                                    label="Galería"
                                    onPick={(img) => void upload({ galleryImageId: img.id })}
                                />
                            </div>
                            {draft.assetId && (
                                <div className="flex items-center gap-3 text-xs text-white/70">
                                    <img
                                        className="size-12 rounded-lg object-cover"
                                        src={"/api/workflows/assets/" + draft.assetId + "?preview=thumb"}
                                        alt="Referencia"
                                    />
                                    <span>Foto de fondo y referencia para el generador de imagen.</span>
                                    <button aria-label="Quitar foto" onClick={() => patch({ assetId: "" })}>
                                        <X size={16} />
                                    </button>
                                </div>
                            )}
                        </fieldset>
                        {!post?.messages.length && (
                            <p className="post-note">
                                Describe tu producto y el objetivo. Te propondré enfoques con titulares, dirección de
                                arte y textos por red. La empresa y la marca se fijan al guardar.
                            </p>
                        )}
                        {post?.messages.map((message, i) => (
                            <div key={i} className={message.role === "user" ? "post-user" : "my-4"}>
                                {message.role === "user" ? message.content : <ChatMarkdown content={message.content} />}
                            </div>
                        ))}
                        {draft.ideas.map(
                            (item, i) =>
                                item.headline && (
                                    <button
                                        key={i}
                                        className="post-choice"
                                        disabled={disabled}
                                        aria-pressed={draft.selected === i}
                                        onClick={() => {
                                            if (draft.selected !== i) patch({ selected: i });
                                            setTab("design");
                                        }}
                                    >
                                        <span className="mb-1 flex justify-between text-xs text-brand">
                                            {item.angle}
                                            {draft.selected === i && <Check size={15} />}
                                        </span>
                                        {item.headline}
                                    </button>
                                ),
                        )}
                        <div ref={chatEnd} />
                    </div>
                    <div className="border-t border-white/10 p-4">
                        <ModelDialog
                            media="texto"
                            label="Modelo de texto"
                            placeholder="Elegir modelo de texto"
                            selectedId={textModel?.id || ""}
                            onSelect={(textModel) => patch({ textModel })}
                            disabled={disabled}
                            models={textModels.map((m) => ({ ...m, provider_model_id: m.providerModelId }))}
                        />
                        <div className="mt-3 flex items-end gap-2 rounded-2xl border border-white/15 bg-white/5 p-2 focus-within:border-brand">
                            <textarea
                                className="min-w-0 flex-1 resize-none bg-transparent p-2 text-sm outline-none"
                                rows={3}
                                maxLength={4000}
                                placeholder={
                                    post?.messages.length
                                        ? "Pide un cambio o nuevas propuestas…"
                                        : "Ej. Quiero vender diseño web y recibir consultas por WhatsApp."
                                }
                                value={prompt}
                                onChange={(e) => patch({ brief: e.target.value })}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                                        e.preventDefault();
                                        if (!disabled && textModel && prompt.trim()) void execute("suggest");
                                    }
                                }}
                                disabled={disabled}
                            />
                            <button
                                className="post-btn main"
                                aria-label="Enviar al asistente"
                                title="Enviar al asistente"
                                disabled={disabled || !textModel || !prompt.trim()}
                                onClick={() => void execute("suggest")}
                            >
                                <Send size={16} />
                            </button>
                        </div>
                        <p className="mt-2 text-[11px] text-white/55">
                            {textModel
                                ? "Enviar usa tu modelo de texto. Generar el fondo requiere otra confirmación."
                                : "Conecta un modelo de texto en APIs o edita el diseño manualmente."}
                        </p>
                    </div>
                </div>
                <section className="post-design post-scroll" data-active={tab === "design"}>
                    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <p className="post-label">Vista previa</p>
                            <h2 className="mt-1 text-xl font-semibold">Tu publicación</h2>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <select
                                aria-label="Red social"
                                className="post-input"
                                value={draft.channel}
                                disabled={disabled}
                                onChange={(e) => patch({ channel: e.target.value as PostDraft["channel"] })}
                            >
                                {channels.map((c) => (
                                    <option key={c}>{c}</option>
                                ))}
                            </select>
                            <select
                                aria-label="Formato"
                                className="post-input"
                                value={draft.ratio}
                                disabled={disabled}
                                onChange={(e) => patch({ ratio: e.target.value as PostDraft["ratio"] })}
                            >
                                {["4:5", "1:1", "9:16"].map((r, i) => (
                                    <option
                                        value={r}
                                        key={r}
                                        disabled={!!model && !ratios.includes(r) && !url && !draft.template}
                                    >
                                        {["Vertical", "Cuadrado", "Historia"][i]} {r}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>
                    <div className="post-piece">
                        <div className="min-w-0">
                            <HiddenMedia key={url} hidden={!!background && post?.hidden}>
                                <PostArtwork
                                    key={url}
                                    draft={draft}
                                    brand={post?.style || brand}
                                    url={url}
                                    onReady={setRendered}
                                />
                            </HiddenMedia>
                            {url ? (
                                <a
                                    className="mt-2 block text-center text-xs text-brand underline"
                                    href={url + (url.includes("?") ? "&" : "?") + "download=1"}
                                    download
                                >
                                    Descargar fondo original
                                </a>
                            ) : (
                                <button
                                    className="post-btn mt-2 w-full"
                                    aria-pressed={draft.template}
                                    disabled={disabled}
                                    onClick={() => patch({ template: !draft.template })}
                                >
                                    {draft.template ? "✓ Fondo gráfico seleccionado" : "Usar este fondo gráfico"}
                                </button>
                            )}
                            {background && (
                                <button
                                    className="post-btn mt-3 w-full"
                                    disabled={disabled}
                                    onClick={() => void execute("reset-background")}
                                >
                                    Quitar fondo generado
                                </button>
                            )}
                        </div>
                        <fieldset disabled={disabled} className="min-w-0 space-y-3">
                            <label>
                                Titular en el diseño
                                <textarea
                                    className="post-input w-full"
                                    rows={2}
                                    maxLength={100}
                                    value={idea.headline}
                                    onChange={(e) => changeIdea({ headline: e.target.value })}
                                />
                            </label>
                            <label>
                                Texto secundario
                                <textarea
                                    className="post-input w-full"
                                    rows={2}
                                    maxLength={155}
                                    value={idea.subtitle}
                                    onChange={(e) => changeIdea({ subtitle: e.target.value })}
                                />
                            </label>
                            <label>
                                Llamada a la acción
                                <input
                                    className="post-input w-full"
                                    maxLength={55}
                                    value={idea.cta}
                                    onChange={(e) => changeIdea({ cta: e.target.value })}
                                />
                            </label>
                            <label>
                                Texto para {draft.channel}
                                <textarea
                                    className="post-input w-full"
                                    rows={6}
                                    maxLength={3500}
                                    value={idea.captions[draft.channel]}
                                    onChange={(e) =>
                                        changeIdea({ captions: { ...idea.captions, [draft.channel]: e.target.value } })
                                    }
                                />
                            </label>
                            <div className="flex flex-wrap gap-2">
                                <button
                                    className="post-btn"
                                    disabled={!idea.captions[draft.channel]}
                                    onClick={() =>
                                        void navigator.clipboard
                                            .writeText(idea.captions[draft.channel])
                                            .then(() => setNotice("Texto copiado"))
                                            .catch(() => setError("Selecciona el texto para copiarlo."))
                                    }
                                >
                                    <Copy size={15} />
                                    Copiar texto
                                </button>
                                <button
                                    className="post-btn main"
                                    disabled={
                                        rendered !== draft ||
                                        (!url && !draft.template) ||
                                        !idea.headline.trim() ||
                                        !idea.captions[draft.channel].trim() ||
                                        (!dirty && post?.approved)
                                    }
                                    onClick={() => setDialog("approve")}
                                >
                                    <Check size={16} />
                                    Aprobar
                                </button>
                            </div>
                        </fieldset>
                    </div>
                    <div className="mt-6 space-y-3 border-t border-white/10 pt-5">
                        <label>
                            Dirección de arte del fondo
                            <textarea
                                className="post-input w-full"
                                rows={3}
                                maxLength={1600}
                                disabled={disabled}
                                placeholder="Describe el ambiente, sujeto, iluminación y composición…"
                                value={idea.visual}
                                onChange={(e) => changeIdea({ visual: e.target.value })}
                            />
                        </label>
                        {controls}
                        {reason && <p className="text-sm text-amber-200">{reason}</p>}
                        {price}
                        <p className="post-note">
                            Los textos y el logo se añaden al diseño por separado. Cambiar el fondo o el formato crea
                            una nueva versión al guardar.
                        </p>
                    </div>
                </section>
            </main>
            <Dialog
                open={!!dialog}
                onOpenChange={(open) => {
                    if (!open) setDialog(null);
                }}
            >
                <DialogContent className="max-h-[84dvh] overflow-y-auto rounded-2xl bg-[#151719] p-6 text-white sm:max-w-lg">
                    <DialogTitle>
                        {dialog === "generate"
                            ? "Generar un fondo"
                            : dialog === "approve"
                              ? "Aprobar publicación"
                              : dialog === "restore"
                                ? "Restaurar versión"
                                : "Versiones guardadas"}
                    </DialogTitle>
                    <DialogDescription>
                        {dialog === "generate"
                            ? `${model?.label} · ${draft.ratio} · 1 imagen. Tu proveedor puede cobrar por esta solicitud incluso si no hay precio disponible.`
                            : dialog === "approve"
                              ? "Confirma los textos, la oferta y la imagen. La aprobación guarda esta versión sin publicarla en redes."
                              : dialog === "restore"
                                ? "Se recuperará el diseño guardado sin alterar la conversación. Los cambios sin guardar se perderán."
                                : "Puedes recuperar hasta 20 versiones anteriores."}
                    </DialogDescription>
                    {dialog === "history"
                        ? post?.history.map((v) => (
                              <button
                                  key={v.revision}
                                  className="post-btn justify-between"
                                  onClick={() => {
                                      setTarget(v.revision);
                                      setDialog("restore");
                                  }}
                              >
                                  v{v.revision} · {v.draft.ideas[v.draft.selected].headline || v.draft.name}{" "}
                                  {v.approved && "· Aprobado"} · {new Date(v.updatedAt).toLocaleString("es")}
                              </button>
                          ))
                        : dialog && (
                              <>
                                  {dialog === "generate" && price}
                                  <div className="flex justify-end gap-2">
                                      <button className="post-btn" onClick={() => setDialog(null)}>
                                          Cancelar
                                      </button>
                                      <button
                                          className="post-btn main"
                                          disabled={disabled}
                                          onClick={() => void execute(dialog)}
                                      >
                                          {dialog === "generate"
                                              ? "Confirmar generación"
                                              : dialog === "restore"
                                                ? "Restaurar"
                                                : "Confirmar aprobación"}
                                      </button>
                                  </div>
                              </>
                          )}
                </DialogContent>
            </Dialog>
        </div>
    );
}
