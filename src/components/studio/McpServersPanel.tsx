"use client";
import { TextModelPicker } from "@/components/PromptImprover";
import { McpConnectionGuide } from "./McpConnectionGuide";
import { ModelDialog } from "@/components/command-bar/ModelDialog";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ArrowLeft,
    Check,
    Clipboard,
    KeyRound,
    Loader2,
    Pencil,
    Plus,
    RefreshCw,
    Server,
    Trash2,
    X,
} from "lucide-react";
import type { ModelCapabilities } from "@/models/capabilities/types";

interface Connection {
    id: string;
    provider: string;
    name: string;
    enabled: boolean;
    isDefault: boolean;
}

interface McpServer {
    id: string;
    name: string;
    description: string;
    enabled: boolean;
    connectionId: string;
    promptModelId?: string;
    sharedLibrary?: boolean;
    modelAccess?: "all" | "selected";
    imageModelIds: string[];
    videoModelIds: string[];
    createdAt: string;
    updatedAt: string;
    lastUsedAt?: string;
}

const empty = {
    name: "",
    description: "",
    promptModelId: "",
    sharedLibrary: false,
    enabled: true,
    connectionId: "all",
    modelAccess: "all" as "all" | "selected",
    imageModelIds: [] as string[],
    videoModelIds: [] as string[],
};
const input =
    "mt-1.5 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2.5 text-sm text-white outline-none transition focus:border-brand";
const button =
    "rounded-xl border border-white/15 px-3 py-2 text-sm text-white/75 transition hover:border-white/30 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-40";

function providerLabel(provider: string) {
    return (
        (
            {
                openrouter: "OpenRouter",
                openai: "OpenAI",
                higgsfield: "Higgsfield",
                "api-market": "API.market",
                apimart: "APIMart",
                freepik: "Freepik",
                "google-ai-studio": "Google AI Studio",
                "google-vertex": "Google Vertex",
                "vercel-ai-gateway": "Vercel AI Gateway",
            } as Record<string, string>
        )[provider] ?? provider
    );
}

export function McpServersPanel({ onBack }: { onBack: () => void }) {
    const panel = useRef<HTMLElement>(null);
    const [servers, setServers] = useState<McpServer[]>([]);
    const [connections, setConnections] = useState<Connection[]>([]);
    const [images, setImages] = useState<ModelCapabilities[]>([]);
    const [videos, setVideos] = useState<ModelCapabilities[]>([]);
    const [form, setForm] = useState(empty);
    const [editingId, setEditingId] = useState<string>();
    const [busy, setBusy] = useState(true);
    const [message, setMessage] = useState("");
    const [issued, setIssued] = useState<{ id: string; token: string }>();
    const [copied, setCopied] = useState("");

    const load = useCallback(async () => {
        setBusy(true);
        setMessage("");
        try {
            const [serverResponse, connectionResponse] = await Promise.all([
                fetch("/api/admin/mcp-servers", { cache: "no-store" }),
                fetch("/api/admin/connections", { cache: "no-store" }),
            ]);
            const [serverData, connectionData] = await Promise.all([serverResponse.json(), connectionResponse.json()]);
            if (!connectionResponse.ok)
                throw new Error(connectionData.error || "No se pudieron cargar las conexiones.");
            if (!serverResponse.ok) throw new Error(serverData.error || "No se pudieron cargar los MCPs.");
            setServers(serverData.servers ?? []);
            setConnections(
                (connectionData.connections ?? []).filter(
                    (item: Connection) => item.enabled && !["deepseek", "elevenlabs"].includes(item.provider),
                ),
            );
        } catch (error) {
            setMessage(error instanceof Error ? error.message : "No se pudo cargar la configuración.");
        } finally {
            setBusy(false);
        }
    }, []);

    useEffect(() => {
        const timer = window.setTimeout(() => {
            void load();
        }, 0);
        return () => window.clearTimeout(timer);
    }, [load]);
    const selectedConnection = connections.find((item) => item.id === form.connectionId);
    useEffect(() => {
        if (!selectedConnection || form.modelAccess !== "selected") return;
        const controller = new AbortController();
        const getModels = async (mediaType: string) => {
            const response = await fetch(
                `/api/catalog?mediaType=${mediaType}&provider=${encodeURIComponent(selectedConnection.provider)}`,
                { signal: controller.signal, cache: "no-store" },
            );
            if (!response.ok) throw new Error();
            return (await response.json()).models ?? [];
        };
        void Promise.all([getModels("image"), getModels("video")])
            .then(([images, videos]) => {
                if (!controller.signal.aborted) {
                    setImages(images);
                    setVideos(videos);
                }
            })
            .catch(() => {
                if (!controller.signal.aborted) setMessage("No se pudo consultar el catálogo.");
            });
        return () => controller.abort();
    }, [selectedConnection, form.modelAccess]);
    const belongs = useCallback(
        (model: ModelCapabilities) => {
            if (!selectedConnection || model.provider !== selectedConnection.provider) return false;
            if (
                selectedConnection.provider === "api-market" &&
                model.provider_connection_id?.startsWith(selectedConnection.id + ":")
            )
                return true;
            if (model.provider_connection_id) return model.provider_connection_id === selectedConnection.id;
            return false;
        },
        [selectedConnection],
    );
    const availableImages = useMemo(() => images.filter(belongs), [images, belongs]);
    const availableVideos = useMemo(() => videos.filter(belongs), [videos, belongs]);

    function reset() {
        setEditingId(undefined);
        setForm(empty);
        setIssued(undefined);
        setMessage("");
    }
    function edit(server: McpServer, scroll = true) {
        setEditingId(server.id);
        setForm({
            name: server.name,
            description: server.description,
            promptModelId: server.promptModelId ?? "",
            sharedLibrary: !!server.sharedLibrary,
            enabled: server.enabled,
            connectionId: server.connectionId,
            modelAccess: server.modelAccess ?? "selected",
            imageModelIds: server.imageModelIds,
            videoModelIds: server.videoModelIds,
        });
        setIssued(undefined);
        setMessage("");
        if (scroll) panel.current?.scrollTo({ top: 0, behavior: "smooth" });
    }
    function chooseConnection(connectionId: string) {
        setForm((current) => ({ ...current, connectionId, modelAccess: "all", imageModelIds: [], videoModelIds: [] }));
    }
    function toggle(kind: "imageModelIds" | "videoModelIds", id: string) {
        setForm((current) => ({
            ...current,
            [kind]: current[kind].includes(id) ? current[kind].filter((item) => item !== id) : [...current[kind], id],
        }));
    }
    async function save(rotateToken = false) {
        if (
            !form.name.trim() ||
            !form.connectionId ||
            (form.modelAccess === "selected" && !form.imageModelIds.length && !form.videoModelIds.length)
        ) {
            setMessage(
                !form.name.trim()
                    ? "Escribe un nombre para el servidor."
                    : "Marca un modelo o desactiva la selección limitada.",
            );
            return;
        }
        setBusy(true);
        setMessage("");
        try {
            const response = await fetch("/api/admin/mcp-servers", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    ...form,
                    ...(form.modelAccess === "all" ? { imageModelIds: [], videoModelIds: [] } : {}),
                    ...(editingId ? { id: editingId } : {}),
                    ...(rotateToken ? { rotateToken: true } : {}),
                }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "No se pudo guardar el MCP.");
            setServers((current) =>
                editingId
                    ? current.map((item) => (item.id === data.server.id ? data.server : item))
                    : [data.server, ...current],
            );
            if (data.token) {
                setIssued({ id: data.server.id, token: data.token });
                panel.current?.scrollTo({ top: 0, behavior: "smooth" });
            }
            setEditingId(data.server.id);
            if (data.server.modelAccess === "all")
                setForm((current) => ({ ...current, imageModelIds: [], videoModelIds: [] }));
            setMessage(
                rotateToken
                    ? "Token renovado. El anterior dejó de funcionar."
                    : editingId
                      ? "MCP actualizado."
                      : "MCP creado. Guarda el token antes de salir.",
            );
        } catch (error) {
            setMessage(error instanceof Error ? error.message : "No se pudo guardar el MCP.");
        } finally {
            setBusy(false);
        }
    }
    async function remove(server: McpServer) {
        if (!window.confirm(`¿Eliminar “${server.name}”? Sus clientes dejarán de funcionar inmediatamente.`)) return;
        setBusy(true);
        try {
            const response = await fetch(`/api/admin/mcp-servers?id=${encodeURIComponent(server.id)}`, {
                method: "DELETE",
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "No se pudo eliminar.");
            setServers((current) => current.filter((item) => item.id !== server.id));
            if (editingId === server.id) reset();
        } catch (error) {
            setMessage(error instanceof Error ? error.message : "No se pudo eliminar.");
        } finally {
            setBusy(false);
        }
    }
    async function copy(label: string, value: string) {
        try {
            await navigator.clipboard.writeText(value);
        } catch {
            setMessage("Selecciona y copia el valor manualmente.");
            return;
        }
        setCopied(label);
        window.setTimeout(() => setCopied(""), 1800);
    }
    const endpoint =
        editingId && typeof window !== "undefined" ? `${window.location.origin}/api/mcp/${editingId}` : undefined;
    const configSnippet = issued
        ? JSON.stringify({ url: endpoint, headers: { "ocp-apim-subscription-key": issued.token } }, null, 2)
        : "";

    return (
        <main ref={panel} className="h-dvh overflow-y-auto bg-[#070707] px-4 py-6 text-white sm:px-7">
            <section className="mx-auto max-w-7xl pb-16">
                <header className="mb-7 flex flex-wrap items-start justify-between gap-4 pl-14 sm:pl-12">
                    <div>
                        <p className="text-[10px] font-extrabold uppercase tracking-[.18em] text-brand">
                            Integraciones
                        </p>
                        <h1 className="mt-1 text-2xl font-semibold">Servidores MCP</h1>
                        <p className="mt-2 max-w-2xl text-sm leading-6 text-white/50">
                            Conecta tus asistentes al estudio. Cada servidor tiene una URL, un token y permisos propios.
                        </p>
                        <button
                            type="button"
                            onClick={() => document.getElementById("mcp-guide")?.scrollIntoView({ behavior: "smooth" })}
                            className="mt-2 text-sm text-brand hover:underline"
                        >
                            Ver instrucciones de conexión ↓
                        </button>
                    </div>
                    <button type="button" onClick={onBack} className={`${button} inline-flex items-center gap-2`}>
                        <ArrowLeft size={16} />
                        Inicio
                    </button>
                </header>
                {issued && (
                    <section className="mb-6 rounded-[28px] border border-emerald-400/25 bg-emerald-400/[.06] p-5 sm:p-6">
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <p className="text-xs font-bold uppercase tracking-[.14em] text-emerald-300">
                                    Credencial emitida
                                </p>
                                <h2 className="mt-1 text-lg font-semibold">Copia el token antes de salir</h2>
                                <p className="mt-1 text-xs text-white/50">
                                    Por seguridad no volverá a mostrarse. Puedes generar uno nuevo si lo pierdes.
                                </p>
                            </div>
                            <button
                                type="button"
                                aria-label="Cerrar credencial"
                                onClick={() => setIssued(undefined)}
                                className="rounded-lg p-2 text-white/45 hover:bg-white/5 hover:text-white"
                            >
                                <X size={17} />
                            </button>
                        </div>
                        <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
                            <div>
                                <p className="mb-1 text-xs text-white/45">URL MCP</p>
                                <div className="flex gap-2">
                                    <code className="min-w-0 flex-1 overflow-x-auto rounded-xl border border-white/10 bg-black/30 p-3 text-xs text-white/75">
                                        {endpoint}
                                    </code>
                                    <button
                                        type="button"
                                        aria-label="Copiar URL emitida"
                                        onClick={() => void copy("url", endpoint!)}
                                        className={button}
                                    >
                                        {copied === "url" ? <Check size={16} /> : <Clipboard size={16} />}
                                    </button>
                                </div>
                            </div>
                            <div>
                                <p className="mb-1 text-xs text-white/45">Token de acceso</p>
                                <div className="flex gap-2">
                                    <code className="min-w-0 flex-1 overflow-x-auto rounded-xl border border-white/10 bg-black/30 p-3 text-xs text-white/75">
                                        {issued.token}
                                    </code>
                                    <button
                                        type="button"
                                        aria-label="Copiar token"
                                        onClick={() => void copy("token", issued.token)}
                                        className={button}
                                    >
                                        {copied === "token" ? <Check size={16} /> : <Clipboard size={16} />}
                                    </button>
                                </div>
                            </div>
                        </div>
                        <details className="mt-4 text-xs">
                            <summary className="cursor-pointer text-white/60">Ver configuración JSON</summary>
                            <div className="mt-2 flex gap-2">
                                <pre className="min-w-0 flex-1 overflow-x-auto rounded-xl border border-white/10 bg-black/40 p-3 text-white/70">
                                    {configSnippet}
                                </pre>
                                <button
                                    type="button"
                                    aria-label="Copiar configuración"
                                    onClick={() => void copy("config", configSnippet)}
                                    className={`${button} self-start`}
                                >
                                    {copied === "config" ? <Check size={16} /> : <Clipboard size={16} />}
                                </button>
                            </div>
                        </details>
                    </section>
                )}
                <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
                    <form
                        onSubmit={(event) => {
                            event.preventDefault();
                            void save();
                        }}
                        className="min-w-0 space-y-6 rounded-[28px] border border-white/10 bg-[#111] p-5 sm:p-7"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-5">
                            <div>
                                <p className="text-[10px] font-bold uppercase tracking-[.15em] text-brand">
                                    {editingId ? "Editar servidor" : "Nuevo servidor"}
                                </p>
                                <h2 className="mt-1 text-xl font-semibold">
                                    {editingId ? form.name || "MCP" : "Configurar MCP"}
                                </h2>
                            </div>
                            {editingId && (
                                <button type="button" onClick={reset} className={button}>
                                    Nuevo MCP
                                </button>
                            )}
                        </div>
                        <fieldset disabled={busy} className="min-w-0 space-y-5">
                            <div className="grid gap-4 sm:grid-cols-2">
                                <label className="text-sm">
                                    Nombre
                                    <input
                                        value={form.name}
                                        onChange={(event) => setForm({ ...form, name: event.target.value })}
                                        className={input}
                                        placeholder="Ej. Producción de contenido"
                                        maxLength={80}
                                    />
                                </label>
                                <label className="text-sm">
                                    Acceso a APIs
                                    <select
                                        value={form.connectionId}
                                        onChange={(event) => chooseConnection(event.target.value)}
                                        className={input}
                                    >
                                        <option value="all">Todas las APIs activas</option>
                                        {form.connectionId !== "all" && !selectedConnection && (
                                            <option value={form.connectionId}>Conexión no disponible</option>
                                        )}
                                        {connections.map((connection) => (
                                            <option key={connection.id} value={connection.id}>
                                                {connection.name} · {providerLabel(connection.provider)}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            </div>
                            <label className="block text-sm">
                                Descripción
                                <textarea
                                    value={form.description}
                                    onChange={(event) => setForm({ ...form, description: event.target.value })}
                                    className={input}
                                    rows={2}
                                    maxLength={300}
                                    placeholder="Para qué agentes o flujo se usará"
                                />
                            </label>
                            {!connections.length && !busy && (
                                <p className="rounded-xl border border-amber-300/20 bg-amber-300/5 p-4 text-sm text-amber-100">
                                    Puedes guardar el MCP ahora. Para generar, activa una API de imagen o video en el
                                    estudio.
                                </p>
                            )}
                            <section className="rounded-2xl border border-brand/25 bg-brand/5 p-4 text-sm">
                                <h3 className="font-semibold">
                                    {form.modelAccess === "all"
                                        ? "Todos los modelos de imagen y video"
                                        : "Solo los modelos seleccionados"}
                                </h3>
                                <p className="mt-1 text-xs leading-5 text-white/65">
                                    {form.modelAccess === "all"
                                        ? "El asistente podrá consultar y usar modelos actuales y nuevos dentro del acceso elegido. Si omite el modelo, se usará el primero compatible. Las generaciones pueden consumir saldo de las APIs autorizadas."
                                        : "Se conserva la lista de este servidor. Desmarca la opción para incluir todos los modelos disponibles de esta API."}
                                </p>
                                {selectedConnection && (
                                    <label className="mt-3 flex items-center gap-2">
                                        <input
                                            type="checkbox"
                                            checked={form.modelAccess === "selected"}
                                            onChange={(event) =>
                                                setForm({
                                                    ...form,
                                                    modelAccess: event.target.checked ? "selected" : "all",
                                                })
                                            }
                                        />
                                        Limitar a una selección de modelos
                                    </label>
                                )}
                            </section>
                            {selectedConnection && form.modelAccess === "selected" && (
                                <div className="grid gap-5 lg:grid-cols-2">
                                    <ModelPicker
                                        media="imagen"
                                        models={availableImages}
                                        selected={form.imageModelIds}
                                        onToggle={(id) => toggle("imageModelIds", id)}
                                    />
                                    <ModelPicker
                                        media="video"
                                        models={availableVideos}
                                        selected={form.videoModelIds}
                                        onToggle={(id) => toggle("videoModelIds", id)}
                                    />
                                </div>
                            )}
                            <section className="space-y-2 rounded-xl border border-white/10 p-4 text-sm">
                                <h3 className="font-semibold">Mejorar prompts con IA</h3>
                                <p className="text-xs leading-5 text-white/60">Elegí un modelo para autorizar a este MCP a mejorar solo el texto del usuario. Cada mejora puede consumir créditos de esta conexión.</p>
                                <TextModelPicker optional value={form.promptModelId} onChange={promptModelId => setForm({...form, promptModelId})}/>
                            </section>
                            <section className="space-y-2 rounded-xl border border-white/10 p-4 text-sm">
                                <h3 className="font-semibold">Personajes y sistemas de diseño</h3>
                                <p className="text-xs leading-5 text-white/60">
                                    Este MCP puede crear y reutilizar sus propios personajes y marcas en imágenes y
                                    videos compatibles.
                                </p>
                                <label className="flex items-center gap-3 py-2">
                                    <input
                                        type="checkbox"
                                        checked={form.sharedLibrary}
                                        onChange={(event) => setForm({ ...form, sharedLibrary: event.target.checked })}
                                    />
                                    Compartir toda la biblioteca del estudio
                                </label>
                                <p className="text-xs text-white/60">
                                    Quien tenga el token podrá listar y usar también las identidades y referencias de
                                    otros servidores. Déjalo desactivado si el acceso debe ser independiente.
                                </p>
                            </section>
                            <label className="flex items-center gap-2 text-sm">
                                <input
                                    type="checkbox"
                                    checked={form.enabled}
                                    onChange={(event) => setForm({ ...form, enabled: event.target.checked })}
                                />
                                MCP activado
                            </label>
                            <div className="flex flex-wrap gap-2 border-t border-white/10 pt-5">
                                <button
                                    type="submit"
                                    className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#005e79] disabled:opacity-40"
                                >
                                    {busy ? (
                                        <Loader2 size={16} className="animate-spin" />
                                    ) : editingId ? (
                                        <Pencil size={16} />
                                    ) : (
                                        <Plus size={16} />
                                    )}
                                    {editingId ? "Guardar cambios" : "Crear MCP"}
                                </button>
                                {editingId && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (window.confirm("El token actual dejará de funcionar. ¿Continuar?"))
                                                void save(true);
                                        }}
                                        className={`${button} inline-flex items-center gap-2`}
                                    >
                                        <RefreshCw size={15} />
                                        Renovar token
                                    </button>
                                )}
                            </div>
                        </fieldset>
                        {message && (
                            <p role="status" className="text-sm text-white/75">
                                {message}
                            </p>
                        )}
                    </form>
                    <aside className="min-w-0 space-y-4 xl:col-start-2 xl:row-start-1 xl:row-span-2 xl:sticky xl:top-6 xl:self-start">
                        <section className="rounded-[28px] border border-white/10 bg-[#111] p-5">
                            <div className="mb-4 flex items-center justify-between">
                                <div>
                                    <h2 className="font-semibold">MCPs creados</h2>
                                    <p className="mt-1 text-xs text-white/40">{servers.length} configurados</p>
                                </div>
                                <Server size={19} className="text-white/30" />
                            </div>
                            {busy && !servers.length ? (
                                <p className="py-8 text-center text-sm text-white/40">Cargando…</p>
                            ) : (
                                <div className="space-y-3">
                                    {servers.map((server) => {
                                        const connection = connections.find((item) => item.id === server.connectionId);
                                        return (
                                            <article
                                                key={server.id}
                                                className={`rounded-2xl border p-4 ${editingId === server.id ? "border-brand/60 bg-brand/5" : "border-white/10 bg-black/20"}`}
                                            >
                                                <div className="flex items-start gap-3">
                                                    <span
                                                        className={`mt-1.5 h-2.5 w-2.5 rounded-full ${server.enabled ? "bg-emerald-400" : "bg-white/25"}`}
                                                    />
                                                    <div className="min-w-0 flex-1">
                                                        <h3 className="truncate text-sm font-semibold">
                                                            {server.name}
                                                        </h3>
                                                        <p className="mt-1 text-xs text-white/45">
                                                            {server.connectionId === "all"
                                                                ? "Todas las APIs activas"
                                                                : connection?.name || "Conexión no disponible"}
                                                        </p>
                                                        <p className="mt-1 text-[11px] text-white/35">
                                                            {server.modelAccess === "all"
                                                                ? "Todos los modelos"
                                                                : `${server.imageModelIds.length} imagen · ${server.videoModelIds.length} video`}
                                                            {server.lastUsedAt
                                                                ? ` · usado ${new Date(server.lastUsedAt).toLocaleDateString()}`
                                                                : ""}
                                                        </p>
                                                    </div>
                                                </div>
                                                <div className="mt-3 flex gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => edit(server)}
                                                        className={`${button} flex-1 !py-1.5 text-xs`}
                                                    >
                                                        <Pencil size={13} className="mr-1 inline" />
                                                        Editar
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={`${button} !py-1.5 text-xs`}
                                                        onClick={() => {
                                                            if (editingId !== server.id) edit(server, false);
                                                            requestAnimationFrame(() =>
                                                                document.getElementById("mcp-guide")?.scrollIntoView(),
                                                            );
                                                        }}
                                                    >
                                                        Conectar
                                                    </button>
                                                    <button
                                                        type="button"
                                                        aria-label={`Eliminar ${server.name}`}
                                                        onClick={() => void remove(server)}
                                                        className={`${button} !py-1.5 text-amber-200`}
                                                    >
                                                        <Trash2 size={14} />
                                                    </button>
                                                </div>
                                            </article>
                                        );
                                    })}
                                    {!servers.length && (
                                        <p className="rounded-2xl border border-dashed border-white/15 p-5 text-sm leading-6 text-white/40">
                                            Aún no creaste ningún MCP. Cada uno tendrá permisos y token independientes.
                                        </p>
                                    )}
                                </div>
                            )}
                        </section>
                        <section className="rounded-[28px] border border-white/10 bg-black/20 p-5">
                            <div className="flex gap-3">
                                <KeyRound size={19} className="shrink-0 text-brand" />
                                <div>
                                    <h2 className="text-sm font-semibold">Acceso aislado</h2>
                                    <p className="mt-1.5 text-xs leading-5 text-white/45">
                                        Cada token solo puede usar sus modelos y consultar sus propias generaciones.
                                        Desactivar o borrar un MCP corta el acceso.
                                    </p>
                                </div>
                            </div>
                        </section>
                    </aside>
                    <McpConnectionGuide endpoint={endpoint} />
                </div>
            </section>
        </main>
    );
}

function ModelPicker({
    media,
    models,
    selected,
    onToggle,
}: {
    media: "imagen" | "video";
    models: ModelCapabilities[];
    selected: string[];
    onToggle: (id: string) => void;
}) {
    return (
        <div className="min-w-0">
            <ModelDialog
                media={media}
                label={`Modelos de ${media}`}
                placeholder={`Modelos de ${media}`}
                className="h-11 w-full"
                models={models.map((model) => ({ ...model, detail: model.group }))}
                selectedId={selected}
                onSelect={onToggle}
                hint="Marca los modelos que podrá usar este servidor con la conexión elegida."
            />
            <p className="mt-2 text-xs text-white/55 [overflow-wrap:anywhere]">
                {models.length
                    ? models
                          .filter((item) => selected.includes(item.id))
                          .map((item) => item.label)
                          .join(", ")
                    : "Esta conexión no tiene modelos disponibles para este tipo."}
            </p>
        </div>
    );
}
