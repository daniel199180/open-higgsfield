"use client";

import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogClose } from "@/components/ui/dialog";
import { ChatMarkdown } from "./ChatMarkdown";
import { ModelDialog } from "@/components/command-bar/ModelDialog";

import { FormEvent, KeyboardEvent, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
  SlidersHorizontal,
  Settings2,
  Globe2,
  Loader2,
  History,
  MessageSquarePlus,
  Paperclip,
  Pencil,
  Send,
  Sparkles,
  Trash2,
  Brain,
  X,
} from "lucide-react";
import type { ChatMessage, ChatSession, TextModel, WebSource } from "@/chat/types";

type ChatSkillOption = { id: string; label: string; description: string };
const ERROR_MESSAGES: Record<string, string> = {
  ERR_OPENAI_API_KEY_NOT_CONFIGURED: "Conecta OpenAI desde APIs para usar este modelo.",
  ERR_OPENAI_KEY_REJECTED: "Revisa la clave y los permisos de OpenAI en APIs.",
  ERR_OPENAI_MODEL_UNAVAILABLE: "Este modelo de OpenAI ya no está disponible.",
  ERR_OPENAI_CREDITS: "Revisa el saldo de tu cuenta de OpenAI.",
  ERR_OPENAI_RATE_LIMIT: "OpenAI alcanzó un límite de uso. Revisa la cuota y el saldo.",
  ERR_OPENAI_TIMEOUT: "OpenAI tardó demasiado en responder.",
  ERR_OPENAI_NETWORK: "No se pudo conectar con OpenAI.",
  ERR_OPENAI_REQUEST_FAILED: "OpenAI no pudo completar la respuesta.",
  ERR_OPENAI_INVALID_RESPONSE: "OpenAI no devolvió texto.",
  ERR_OPENAI_PARAMETERS: "OpenAI rechazó los parámetros del modelo.",
  ERR_OPENROUTER_API_KEY_NOT_CONFIGURED: "Conecta OpenRouter desde APIs para usar el chat.",
  ERR_OPENROUTER_AUTH: "OpenRouter rechazó la clave. Revísala en APIs.",
  ERR_OPENROUTER_CREDITS: "OpenRouter informó saldo insuficiente o un límite de gasto.",
  ERR_OPENROUTER_MODEL_UNAVAILABLE: "El modelo ya no está disponible en OpenRouter.",
  ERR_OPENROUTER_RATE_LIMIT: "OpenRouter alcanzó el límite de solicitudes. Espera un momento.",
  ERR_OPENROUTER_TIMEOUT: "OpenRouter tardó demasiado en responder.",
  ERR_OPENROUTER_NETWORK: "No se pudo conectar con OpenRouter.",
  ERR_OPENROUTER_PROVIDER_UNAVAILABLE: "El proveedor del modelo no está disponible.",
  ERR_OPENROUTER_INVALID_RESPONSE: "El modelo devolvió una respuesta no válida.",
  ERR_APIMART_API_KEY_NOT_CONFIGURED: "Conecta APIMart desde APIs para usar este modelo.",
  ERR_APIMART_KEY_REJECTED: "APIMart rechazó la clave. Revísala en APIs.",
  ERR_APIMART_CREDITS: "APIMart informó saldo insuficiente o un límite de cuenta.",
  ERR_APIMART_RATE_LIMIT: "APIMart alcanzó el límite de solicitudes. Espera un momento.",
  ERR_APIMART_TIMEOUT: "APIMart tardó demasiado en responder.",
  ERR_APIMART_REQUEST_FAILED: "APIMart no pudo completar la respuesta.",
  ERR_APIMART_PARAMETERS: "APIMart rechazó los parámetros del modelo.",
  ERR_DEEPSEEK_API_KEY_NOT_CONFIGURED: "Conecta DeepSeek desde APIs para usar el chat y la búsqueda web.",
  ERR_DEEPSEEK_KEY_REJECTED: "DeepSeek rechazó la clave. Revísala en APIs.",
  ERR_DEEPSEEK_CREDITS: "DeepSeek informó saldo insuficiente.",
  ERR_DEEPSEEK_RATE_LIMIT: "DeepSeek alcanzó el límite de solicitudes.",
  ERR_DEEPSEEK_TIMEOUT: "DeepSeek tardó demasiado en responder.",
  ERR_DEEPSEEK_NETWORK: "No se pudo conectar con DeepSeek.",
  ERR_DEEPSEEK_REQUEST_FAILED: "DeepSeek no pudo completar la respuesta.",
  ERR_DEEPSEEK_PARAMETERS: "DeepSeek rechazó los parámetros del modelo.",
  ERR_DEEPSEEK_MODEL_UNAVAILABLE: "El modelo ya no está disponible en DeepSeek.",
  ERR_CHAT_ATTACHMENT_UNSUPPORTED: "Ese tipo de archivo no está soportado. Usa TXT, MD, CSV, JSON o LOG.",
  ERR_CHAT_ATTACHMENT_TOO_LARGE: "Los adjuntos superan el límite de tamaño permitido.",
  ERR_OPENUNCENSORED_API_KEY_NOT_CONFIGURED: "Conecta OpenUncensored desde APIs para usar sus modelos.",
  ERR_OPENUNCENSORED_KEY_REJECTED: "OpenUncensored rechazó la clave. Revísala en APIs.",
  ERR_OPENUNCENSORED_CREDITS: "OpenUncensored informó saldo insuficiente.",
  ERR_OPENUNCENSORED_RATE_LIMIT: "OpenUncensored alcanzó el límite de solicitudes.",
  ERR_OPENUNCENSORED_TIMEOUT: "OpenUncensored tardó demasiado en responder.",
  ERR_OPENUNCENSORED_NETWORK: "No se pudo conectar con OpenUncensored.",
  ERR_OPENUNCENSORED_REQUEST_FAILED: "OpenUncensored no pudo completar la respuesta.",
  ERR_OPENUNCENSORED_PARAMETERS: "OpenUncensored rechazó los parámetros del modelo.",
  ERR_OPENUNCENSORED_MODEL_UNAVAILABLE: "El modelo ya no está disponible en OpenUncensored.",
};
function errorMessage(code: string): string {
  return ERROR_MESSAGES[code] ?? "No se pudo completar la respuesta. Inténtalo de nuevo.";
}
function formatDate(value: string): string {
  const date = new Date(value);
  const now = new Date();
  return date.toDateString() === now.toDateString()
    ? date.toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("es", { day: "2-digit", month: "short" });
}

function SourceList({ sources }: { sources: WebSource[] }) {
  return (
    <div className="mt-3 border-t border-white/10 pt-3">
      <p className="mb-2 text-[10px] font-bold uppercase tracking-[.14em] text-white/40">Fuentes consultadas</p>
      <div className="space-y-1.5">
        {sources.map((source) => (
          <a
            key={source.url}
            href={source.url}
            target="_blank"
            rel="noreferrer"
            className="block truncate text-xs text-brand hover:underline"
          >
            {source.title}
          </a>
        ))}
      </div>
    </div>
  );
}

export function TextChatStudio({
  onPost,
}: {
  onPost: (seed: { prompt: string; textModel: string; image?: File }) => void;
}) {
  const [models, setModels] = useState<TextModel[]>([]);
  const [skills, setSkills] = useState<ChatSkillOption[]>([]);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [modelId, setModelId] = useState("");
  const [input, setInput] = useState("");
  const [webSearch, setWebSearch] = useState(false);
  const [reasoning, setReasoning] = useState(false);
  const [skillId, setSkillId] = useState("general");
  const [attachments, setAttachments] = useState<File[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingSession, setLoadingSession] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const [mobileSidebar, setMobileSidebar] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [creating, setCreating] = useState(false);
  const locked = streaming || loading || loadingSession || creating;
  // Safari resizes the visual viewport, not the layout viewport, for its keyboard.
  useEffect(() => {
    const viewport = window.visualViewport;
    const frame = frameRef.current;
    if (!viewport || !frame) return;
    const resize = () => {
      if (viewport.scale !== 1) return;
      const list = scrollRef.current;
      const atEnd = list && list.scrollHeight - list.scrollTop - list.clientHeight < 48;
      frame.dataset.compact = String(viewport.height < 290);
      frame.style.height = viewport.height + "px";
      frame.style.top = viewport.offsetTop + "px";
      if (list && atEnd) list.scrollTop = list.scrollHeight;
    };
    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
    };
  }, []);
  useEffect(() => {
    const field = composerRef.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = field.scrollHeight + "px";
  }, [input]);
  async function newChat() {
    if (locked) return;
    setCreating(true);
    try {
      await createSession();
    } catch {
      setMobileSidebar(false);
      setError("No se pudo crear la conversación.");
    } finally {
      setCreating(false);
    }
  }
  const selectedModel = useMemo(() => models.find((model) => model.id === modelId), [models, modelId]);
  // Keep unsent files and text with their conversation while the chat is open.
  const drafts = useRef(new Map<string, { input: string; attachments: File[] }>());
  function switchDraft(id: string) {
    if (id === activeSessionId) return;
    if (activeSessionId && (input || attachments.length)) drafts.current.set(activeSessionId, { input, attachments });
    const draft = drafts.current.get(id);
    drafts.current.delete(id);
    setInput(draft?.input ?? "");
    setAttachments(draft?.attachments ?? []);
    setActiveSessionId(id);
  }
  async function createSession(nextModelId = modelId) {
    const response = await fetch("/api/chat/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ modelId: nextModelId || undefined, webSearch, reasoning, skillId }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "No se pudo crear la sesión.");
    const session = data.session as ChatSession;
    setSessions((current) => [session, ...current.filter((item) => item.id !== session.id)]);
    switchDraft(session.id);
    setMessages([]);
    setError("");
    setMobileSidebar(false);
  }
  const loadInitialSession = useEffectEvent((id: string) => loadSession(id));
  async function loadSession(id: string) {
    if (!id) return;
    setLoadingSession(true);
    setError("");
    try {
      const response = await fetch(`/api/chat/sessions/${id}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo cargar la sesión.");
      const session = data.session as ChatSession & { messages: ChatMessage[] };
      switchDraft(session.id);
      setMessages(session.messages);
      if (session.modelId) setModelId(session.modelId);
      setWebSearch(Boolean(session.webSearch));
      setReasoning(Boolean(session.reasoning));
      setSkillId(session.skillId || "general");
      setMobileSidebar(false);
    } catch (caught) {
      setMobileSidebar(false);
      setError(caught instanceof Error ? caught.message : "No se pudo cargar la sesión.");
    } finally {
      setLoadingSession(false);
    }
  }
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [modelsResponse, sessionsResponse, skillsResponse] = await Promise.all([
          fetch("/api/chat/models", { cache: "no-store" }),
          fetch("/api/chat/sessions", { cache: "no-store" }),
          fetch("/api/chat/skills", { cache: "no-store" }),
        ]);
        const modelsData = await modelsResponse.json();
        const sessionsData = await sessionsResponse.json();
        const skillsData = await skillsResponse.json();
        if (cancelled) return;
        const nextModels = (modelsData.models ?? []) as TextModel[];
        const nextSessions = (sessionsData.sessions ?? []) as ChatSession[];
        setModels(nextModels);
        setSessions(nextSessions);
        setSkills((skillsData.skills ?? []) as ChatSkillOption[]);
        const initialModel = nextSessions[0]?.modelId || nextModels[0]?.id || "";
        setModelId(initialModel);
        if (nextSessions[0]) await loadInitialSession(nextSessions[0].id);
        else {
          const response = await fetch("/api/chat/sessions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              modelId: initialModel || undefined,
              webSearch: false,
              reasoning: false,
              skillId: "general",
            }),
          });
          const data = await response.json();
          if (!cancelled && response.ok) {
            setSessions([data.session]);
            setActiveSessionId(data.session.id);
          }
        }
      } catch {
        if (!cancelled) setError("No se pudo cargar el chat.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messages, streaming]);
  async function patchSession(values: Record<string, unknown>) {
    if (!activeSessionId) return;
    const response = await fetch(`/api/chat/sessions/${activeSessionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    if (response.ok) {
      const data = await response.json();
      setSessions((current) => current.map((session) => (session.id === activeSessionId ? data.session : session)));
    }
  }
  async function handleModelChange(nextModelId: string) {
    setModelId(nextModelId);
    if (nextModelId) await patchSession({ modelId: nextModelId });
  }
  async function handleSettingChange(kind: "webSearch" | "reasoning" | "skillId", value: boolean | string) {
    if (kind === "webSearch") setWebSearch(Boolean(value));
    if (kind === "reasoning") setReasoning(Boolean(value));
    if (kind === "skillId") setSkillId(String(value));
    await patchSession({ [kind]: value });
  }
  async function handleDelete(session: ChatSession) {
    if (!window.confirm(`¿Eliminar “${session.title}”?`)) return;
    const response = await fetch(`/api/chat/sessions/${session.id}`, { method: "DELETE" });
    if (!response.ok) return;
    const next = sessions.filter((item) => item.id !== session.id);
    setSessions(next);
    if (activeSessionId === session.id) {
      if (next[0]) await loadSession(next[0].id);
      else await createSession(modelId);
    }
    drafts.current.delete(session.id);
  }
  async function handleRename(session: ChatSession) {
    const title = window.prompt("Nombre de la conversación", session.title);
    if (!title?.trim()) return;
    const response = await fetch(`/api/chat/sessions/${session.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });
    if (response.ok) {
      const data = await response.json();
      setSessions((current) => current.map((item) => (item.id === session.id ? data.session : item)));
    }
  }
  function openPost(prompt = input, image?: File) {
    onPost({ prompt: prompt.trim().slice(0, 4000), textModel: modelId, image });
  }
  function selectFiles(event: React.ChangeEvent<HTMLInputElement>) {
    const next = Array.from(event.target.files ?? []);
    event.target.value = "";
    const photo = next.find((file) => file.type.startsWith("image/"));
    if (photo) {
      if (next.length > 1 || attachments.length) {
        setError("Para iniciar un posteo selecciona solo una imagen.");
        return;
      }
      openPost(input, photo);
      return;
    }
    setAttachments((current) => [...current, ...next].slice(0, 8));
  }
  async function sendMessage(event?: FormEvent) {
    event?.preventDefault();
    const content = input.trim();
    if ((!content && !attachments.length) || locked || !activeSessionId || !modelId) return;
    const displayContent = content || "Analiza los archivos adjuntos.";
    const attachmentNames = attachments.map((file) => file.name);
    setInput("");
    setAttachments([]);
    setError("");
    const userId = `pending-user-${Date.now()}`;
    const assistantId = `pending-assistant-${Date.now()}`;
    const now = new Date().toISOString();
    setMessages((current) => [
      ...current,
      {
        id: userId,
        sessionId: activeSessionId,
        role: "user",
        content: displayContent,
        modelId,
        attachmentNames,
        createdAt: now,
      },
      { id: assistantId, sessionId: activeSessionId, role: "assistant", content: "", modelId, createdAt: now },
    ]);
    setStreaming(true);
    try {
      const body = new FormData();
      body.set("modelId", modelId);
      body.set("content", displayContent);
      body.set("webSearch", String(webSearch));
      body.set("reasoning", String(reasoning));
      body.set("skillId", skillId);
      for (const file of attachments) body.append("files", file, file.name);
      const response = await fetch(`/api/chat/sessions/${activeSessionId}/messages`, { method: "POST", body });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "ERR_OPENROUTER_REQUEST_FAILED");
      }
      const reader = response.body?.getReader();
      if (!reader) throw new Error("ERR_OPENROUTER_INVALID_RESPONSE");
      const decoder = new TextDecoder();
      let buffer = "";
      let failed = false;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          try {
            const payload = JSON.parse(line.slice(5).trim()) as {
              type?: string;
              delta?: string;
              error?: string;
              message?: ChatMessage;
              sources?: WebSource[];
            };
            if (payload.type === "sources" && payload.sources)
              setMessages((current) =>
                current.map((item) => (item.id === assistantId ? { ...item, sources: payload.sources } : item)),
              );
            if (payload.type === "delta" && payload.delta)
              setMessages((current) =>
                current.map((item) =>
                  item.id === assistantId ? { ...item, content: item.content + payload.delta } : item,
                ),
              );
            if (payload.type === "error") {
              failed = true;
              setError(errorMessage(payload.error || ""));
            }
            if (payload.type === "done" && payload.message)
              setMessages((current) => current.map((item) => (item.id === assistantId ? payload.message! : item)));
          } catch {
            /* Ignorar fragmentos incompletos. */
          }
        }
      }
      if (failed) setMessages((current) => current.filter((item) => item.id !== assistantId));
      const sessionsResponse = await fetch("/api/chat/sessions", { cache: "no-store" });
      if (sessionsResponse.ok) setSessions((await sessionsResponse.json()).sessions ?? []);
    } catch (caught) {
      setMessages((current) => current.filter((item) => item.id !== assistantId));
      setError(errorMessage(caught instanceof Error ? caught.message : ""));
    } finally {
      setStreaming(false);
    }
  }
  function onComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      !event.nativeEvent.isComposing &&
      event.key === "Enter" &&
      !event.shiftKey &&
      !window.matchMedia("(pointer: coarse)").matches
    ) {
      event.preventDefault();
      void sendMessage();
    }
  }
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)");
    const close = () => {
      if (desktop.matches) setMobileSidebar(false);
    };
    desktop.addEventListener("change", close);
    return () => desktop.removeEventListener("change", close);
  }, []);
  const modelSelector = (compact: boolean) => (
    <ModelDialog
      media="texto"
      label="Modelo de texto"
      className={compact ? "h-11 flex-1 gap-1 rounded-full px-2.5" : "max-w-[min(52vw,360px)]"}
      selectedId={modelId}
      disabled={locked}
      onSelect={(id) => void handleModelChange(id)}
      models={models.map((item) => ({
        ...item,
        provider_model_id: item.providerModelId,
        detail: item.contextLength ? `Contexto de ${Math.round(item.contextLength / 1000)}k tokens` : undefined,
      }))}
    />
  );
  const skillPicker = (compact: boolean) => (
    <select
      value={skillId}
      onChange={(event) => void handleSettingChange("skillId", event.target.value)}
      disabled={streaming}
      aria-label="Skill de conversación"
      className={
        compact
          ? "h-12 w-full min-w-0 rounded-xl border border-white/15 bg-[#212121] px-3 text-base"
          : "max-w-32 rounded-xl border border-white/10 bg-white/[.06] px-2.5 py-2 text-xs text-white"
      }
    >
      <option value="general" className="bg-[#111]">
        Skill: General
      </option>
      {skills
        .filter((skill) => skill.id !== "general")
        .map((skill) => (
          <option key={skill.id} value={skill.id} className="bg-[#111]">
            Skill: {skill.label}
          </option>
        ))}
    </select>
  );
  const settings = (
    <Dialog>
      <DialogTrigger
        type="button"
        aria-label="Opciones del chat"
        className="relative grid size-11 shrink-0 place-items-center rounded-full bg-white/5"
      >
        <SlidersHorizontal size={19} />
        {(webSearch || reasoning || skillId !== "general") && (
          <span className="absolute right-1 top-1 size-2 rounded-full bg-brand" />
        )}
      </DialogTrigger>
      <DialogContent
        initialFocus={false}
        showCloseButton={false}
        overlayClassName="bg-black/65"
        className="top-auto bottom-0 max-h-[90dvh] max-w-full translate-y-0 gap-3 overflow-y-auto rounded-t-3xl rounded-b-none border-t border-white/10 bg-[#141414] px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-white sm:max-w-md"
      >
        <div className="flex items-center justify-between">
          <DialogTitle className="text-lg font-semibold">Opciones del chat</DialogTitle>
          <DialogClose aria-label="Cerrar opciones" className="grid size-11 place-items-center rounded-full bg-white/5">
            <X size={18} />
          </DialogClose>
        </div>
        {(
          [
            ["webSearch", "Buscar en internet", "Usa DeepSeek y puede tener costo.", Globe2, webSearch],
            ["reasoning", "Razonamiento", "La respuesta puede tardar más.", Brain, reasoning],
          ] as const
        ).map(([key, label, detail, Icon, enabled]) => (
          <button
            type="button"
            key={key}
            role="switch"
            aria-checked={enabled}
            aria-label={label}
            disabled={locked}
            onClick={() => void handleSettingChange(key, !enabled)}
            className="flex min-h-14 items-center gap-3 text-left disabled:opacity-50"
          >
            <Icon size={20} className={enabled ? "text-brand" : "text-white/60"} />
            <span className="min-w-0 flex-1 font-medium">
              {label}
              <span className="mt-1 block text-xs font-normal text-white/55">{detail}</span>
            </span>
            <span
              className={`flex h-6 w-11 shrink-0 items-center rounded-full p-1 ${enabled ? "bg-brand" : "bg-white/20"}`}
            >
              <span
                className={`size-4 rounded-full transition-transform ${enabled ? "translate-x-5 bg-black" : "bg-white"}`}
              />
            </span>
          </button>
        ))}
        {skillPicker(true)}
        <div className="grid gap-1 border-t border-white/10 pt-2">
          <DialogClose disabled={locked} onClick={() => openPost()} className="flex h-12 items-center gap-3 text-brand">
            <Sparkles size={19} />
            Crear posteo
          </DialogClose>
          <DialogClose
            onClick={() => window.dispatchEvent(new Event("open-higgsfield:open-connections"))}
            className="flex h-12 items-center gap-3"
          >
            <Settings2 size={19} />
            Conexiones de APIs
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
  return (
    <div ref={frameRef} className="group/chat relative flex h-dvh min-h-0 bg-[#050505] text-white">
      <aside
        className={`${mobileSidebar ? "flex" : "hidden"} fixed inset-0 z-50 flex-col bg-[#0c0c0c] lg:relative lg:z-auto lg:flex lg:w-[280px] lg:shrink-0 lg:border-r lg:border-white/10`}
      >
        <div className="flex items-center justify-between border-b border-white/10 p-4">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[.18em] text-brand">OpenCreativity</p>
            <h1 className="mt-1 text-lg font-semibold">Chat IA</h1>
          </div>
          <button
            type="button"
            aria-label="Cerrar historial"
            onClick={() => setMobileSidebar(false)}
            className="grid size-11 place-items-center rounded-xl text-white/55 hover:bg-white/5 hover:text-white lg:hidden"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-3">
          <button
            type="button"
            disabled={locked}
            onClick={() => void newChat()}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[.06] px-3 py-2.5 text-sm font-semibold transition hover:border-brand/50 hover:bg-brand/10"
          >
            <MessageSquarePlus size={17} /> Nueva conversación
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          {sessions.length === 0 && (
            <p className="px-3 py-8 text-center text-xs text-white/35">Tus conversaciones aparecerán aquí.</p>
          )}
          <div className="space-y-1">
            {sessions.map((session) => (
              <div
                key={session.id}
                className={`group flex items-center gap-1 rounded-xl px-2 py-1 transition ${session.id === activeSessionId ? "bg-white/10" : "hover:bg-white/[.05]"}`}
              >
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => void loadSession(session.id)}
                  className="min-w-0 flex-1 px-2 py-2 text-left"
                >
                  <span className="block truncate text-sm text-white/85">{session.title}</span>
                  <span className="mt-0.5 block text-[10px] text-white/35">
                    {session.messageCount ? `${session.messageCount} mensajes · ` : ""}
                    {formatDate(session.updatedAt)}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => void handleRename(session)}
                  aria-label="Renombrar conversación"
                  className="grid size-11 place-items-center rounded-lg text-white/60 [@media(hover:hover)]:invisible group-hover:visible group-focus-within:visible hover:bg-white/10 hover:text-white "
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => void handleDelete(session)}
                  aria-label="Eliminar conversación"
                  className="grid size-11 place-items-center rounded-lg text-white/60 [@media(hover:hover)]:invisible group-hover:visible group-focus-within:visible hover:bg-amber-500/15 hover:text-amber-300 "
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>
        <div className="border-t border-white/10 p-3 text-[11px] leading-5 text-white/35">
          Historial persistente, con ajustes independientes por conversación.
        </div>
      </aside>
      <main inert={mobileSidebar} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="group-data-[compact=true]/chat:hidden flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/10 px-3 py-3 lg:px-7">
          <div className="flex min-h-12 w-full min-w-0 items-center gap-1 pl-14 md:pl-0 lg:w-auto lg:gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-brand">Chat IA</p>
              <h2 className="truncate text-sm font-semibold lg:text-base">
                {sessions.find((session) => session.id === activeSessionId)?.title || "Nueva conversación"}
              </h2>
            </div>
            <button
              type="button"
              aria-label="Abrir historial"
              disabled={locked}
              onClick={() => setMobileSidebar(true)}
              className="grid size-11 shrink-0 place-items-center rounded-full text-white/75 disabled:opacity-40 lg:hidden"
            >
              <History size={21} />
            </button>
            <button
              type="button"
              aria-label="Nueva conversación"
              disabled={locked}
              onClick={() => void newChat()}
              className="grid size-11 shrink-0 place-items-center rounded-full bg-brand/10 text-brand disabled:opacity-40 lg:hidden"
            >
              <MessageSquarePlus size={20} />
            </button>
          </div>
          <div className="hidden min-w-0 flex-wrap items-center gap-2 lg:flex">
            <button
              type="button"
              disabled={streaming}
              onClick={() => openPost()}
              className="inline-flex h-9 items-center gap-2 rounded-xl bg-brand px-3 text-xs font-bold text-black disabled:opacity-50"
            >
              <Sparkles size={15} />
              Crear posteo
            </button>
            {modelSelector(false)}
            <button
              type="button"
              disabled={locked}
              onClick={() => void handleSettingChange("webSearch", !webSearch)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs ${webSearch ? "border-cyan-300/60 bg-cyan-300/15 text-cyan-100" : "border-white/10 text-white/55 hover:text-white"}`}
              title="Buscar en internet"
            >
              <Globe2 size={14} />
              Web
            </button>
            <button
              type="button"
              disabled={locked}
              onClick={() => void handleSettingChange("reasoning", !reasoning)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs ${reasoning ? "border-violet-300/60 bg-violet-300/15 text-violet-100" : "border-white/10 text-white/55 hover:text-white"}`}
              title="Modo razonamiento"
            >
              <Brain size={14} />
              Razona
            </button>
            {skillPicker(false)}
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event("open-higgsfield:open-connections"))}
              className="hidden rounded-xl border border-white/10 px-3 py-2 text-xs text-white/55 hover:border-white/25 hover:text-white sm:block"
            >
              APIs
            </button>
          </div>
        </header>
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col px-3 py-4 sm:px-8 lg:py-8">
            {loading || loadingSession ? (
              <div className="flex flex-1 items-center justify-center text-sm text-white/45">
                <Loader2 className="mr-2 animate-spin" size={18} />
                Cargando conversación…
              </div>
            ) : messages.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center text-center">
                <div className="grid h-16 w-16 place-items-center rounded-3xl border border-brand/20 bg-brand/10 text-brand">
                  <Sparkles size={28} />
                </div>
                <h3 className="mt-5 text-2xl font-semibold">¿En qué trabajamos?</h3>
                <p className="mt-2 max-w-md text-sm leading-6 text-white/45">
                  Cuéntame tu idea o adjunta una foto para crear un posteo con tu marca. También puedo investigar y
                  redactar textos.
                </p>
                {!models.length && (
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new Event("open-higgsfield:open-connections"))}
                    className="mt-5 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold hover:bg-[#005e79]"
                  >
                    Configurar proveedor de texto
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-8 pb-8">
                {messages.map((message) => (
                  <div
                    key={message.id}
                    className={`flex gap-3 ${message.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`min-w-0 max-w-[min(92%,760px)] [overflow-wrap:anywhere] rounded-2xl px-4 py-3 ${message.role === "user" ? "rounded-br-md bg-primary text-white" : "rounded-bl-md border border-white/10 bg-white/[.045] text-white/85"}`}
                    >
                      <div className="mb-1 text-[10px] font-semibold uppercase tracking-[.12em] text-white/40">
                        {message.role === "user" ? "Tú" : selectedModel?.label || "Asistente"}
                      </div>
                      {message.role === "assistant" ? (
                        <ChatMarkdown content={message.content || (streaming ? "…" : "")} />
                      ) : (
                        <p className="whitespace-pre-wrap break-words text-[15px] leading-7">{message.content}</p>
                      )}
                      {message.role === "assistant" && !streaming && (
                        <button
                          type="button"
                          className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-brand"
                          onClick={() =>
                            openPost(
                              input || (message.content.startsWith("Sí. **OpenCreativity") ? "" : message.content),
                            )
                          }
                        >
                          <Sparkles size={14} />
                          Crear posteo
                        </button>
                      )}
                      {message.attachmentNames?.length ? (
                        <p className="mt-2 text-xs text-white/60">📎 {message.attachmentNames.join(", ")}</p>
                      ) : null}
                      {message.role === "assistant" && message.sources?.length ? (
                        <SourceList sources={message.sources} />
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {error && (
              <div className="mx-auto mt-4 max-w-xl rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
                {error}
              </div>
            )}
          </div>
        </div>
        <div className="group-data-[compact=true]/chat:max-h-full group-data-[compact=true]/chat:overflow-auto shrink-0 px-2 pt-1 pb-[max(.5rem,env(safe-area-inset-bottom))] lg:border-t lg:border-white/10 lg:px-8 lg:pt-4 lg:pb-5">
          <form onSubmit={(event) => void sendMessage(event)} className="mx-auto max-w-4xl">
            <div className="rounded-2xl border border-white/15 bg-white/[.06] shadow-2xl shadow-black/30 transition focus-within:border-brand/60">
              <div className="flex gap-2 overflow-x-auto px-3 pt-2 empty:hidden">
                {attachments.map((file, index) => (
                  <span
                    key={`${file.name}-${index}`}
                    className="inline-flex max-w-full shrink-0 items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-xs text-white/70"
                  >
                    📎 <span className="max-w-48 truncate">{file.name}</span>
                    <button
                      type="button"
                      className="grid size-9 place-items-center"
                      aria-label={`Quitar ${file.name}`}
                      onClick={() => setAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                    >
                      <X size={13} />
                    </button>
                  </span>
                ))}
              </div>
              <div className="relative">
                <textarea
                  ref={composerRef}
                  aria-label="Mensaje"
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={onComposerKeyDown}
                  disabled={locked || !modelId}
                  rows={1}
                  placeholder={models.length ? "Escribe un mensaje…" : "Configura un proveedor para comenzar…"}
                  className="block group-data-[compact=true]/chat:max-h-11 max-h-[min(18dvh,144px)] min-h-11 w-full resize-none bg-transparent px-4 pt-3 pb-2 text-base lg:max-h-48 lg:min-h-14 lg:py-4 lg:pr-24 lg:text-sm leading-6 text-white outline-none placeholder:text-white/35 disabled:cursor-not-allowed disabled:opacity-50"
                />
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  accept="image/png,image/jpeg,image/webp,image/avif,.txt,.md,.markdown,.csv,.json,.log,text/plain,text/markdown,text/csv,application/json"
                  className="hidden"
                  onChange={selectFiles}
                />
                <div className="flex items-center gap-1.5 px-2 pb-2 lg:contents">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={streaming}
                    title="Adjuntar texto o iniciar un posteo con una foto"
                    aria-label="Adjuntar archivos"
                    className="grid size-11 shrink-0 lg:absolute lg:bottom-3 lg:right-14 lg:size-9 place-items-center rounded-xl text-white/55 hover:bg-white/10 hover:text-white disabled:opacity-30"
                  >
                    <Paperclip size={20} />
                  </button>
                  <div className="flex min-w-0 flex-1 items-center gap-1.5 lg:hidden">
                    {modelSelector(true)}
                    {settings}
                  </div>
                  <button
                    type="submit"
                    disabled={locked || !activeSessionId || (!input.trim() && !attachments.length) || !modelId}
                    aria-label="Enviar mensaje"
                    className="grid size-11 shrink-0 place-items-center rounded-full bg-primary lg:absolute lg:bottom-3 lg:right-3 lg:size-9 lg:rounded-xl text-white transition hover:bg-[#005e79] disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    {streaming ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                  </button>
                </div>
              </div>
            </div>
            <p className="mt-2 hidden text-center lg:block text-[10px] text-white/25">
              Enter para enviar · Shift+Enter para una nueva línea · Web consulta DeepSeek y puede tener costo.
            </p>
          </form>
        </div>
      </main>
    </div>
  );
}
