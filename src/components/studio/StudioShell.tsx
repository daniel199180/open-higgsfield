"use client";

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { CommandBar } from "@/components/command-bar/CommandBar";
import { ResultsGrid } from "@/components/tasks/ResultsGrid";
import type { StudioMode } from "@/components/studio/StudioModePill";
import { mergeRuntimeCatalog } from "@/lib/runtime-catalog";
import { AdminAccess } from "./AdminAccess";
import type { PostSeed } from "./PostsStudio";
import { StudioNavigation, type Destination, type Workspace } from "./StudioNavigation";
import { AppPanel, useAppInstall } from "./AppPanel";
import { UsagePanel } from "./UsagePanel";

const WorkflowStudio = lazy(() => import("@/components/workflows/WorkflowStudio").then(module => ({ default: module.WorkflowStudio })));
const SocialStudio = lazy(() => import("@/components/social/SocialStudio").then(module => ({ default: module.SocialStudio })));
const CarouselResults = lazy(() => import("@/components/social/CarouselResults").then(module => ({ default: module.CarouselResults })));
const LogoResults = lazy(() => import("@/components/studio/LogoResults").then(module => ({ default: module.LogoResults })));
const AudioStudio = lazy(() => import("@/components/studio/AudioStudio").then(module => ({ default: module.AudioStudio })));
const ImageEditingStudio = lazy(() => import("@/components/studio/ImageEditingStudio").then(module => ({ default: module.ImageEditingStudio })));
const CharacterStudio = lazy(() => import("@/components/characters/CharacterStudio").then(module => ({ default: module.CharacterStudio })));
const CompanyLibrary = lazy(() => import("@/components/studio/CompanyLibrary").then(module => ({ default: module.CompanyLibrary })));
const PromptLibraryStudio = lazy(() => import("@/components/prompts/PromptLibraryStudio").then(module => ({ default: module.PromptLibraryStudio })));
const AdminConnectionsPanel = lazy(() => import("@/components/studio/AdminConnectionsPanel").then(module => ({ default: module.AdminConnectionsPanel })));
const PostsStudio = lazy(() => import("./PostsStudio").then(module => ({ default: module.PostsStudio })));
const TextChatStudio = lazy(() => import("./TextChatStudio").then(module => ({ default: module.TextChatStudio })));
const McpServersPanel = lazy(() => import("./McpServersPanel").then(module => ({ default: module.McpServersPanel })));

export function StudioShell({ initialAuthenticated, initialAdminConfigured }: { initialAuthenticated: boolean; initialAdminConfigured: boolean }) {
  const install = useAppInstall();
  const [mode, setMode] = useState<StudioMode>("image");
  const [navExpanded, setNavExpanded] = useState(false);
  const [usageOpen, setUsageOpen] = useState(false);
  const [workspace, setWorkspace] = useState<Workspace>("studio");
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [adminConfigured, setAdminConfigured] = useState(initialAdminConfigured);
  const beforeLeaveWorkflow = useRef<(() => Promise<boolean>) | null>(null);
  const [postSeed, setPostSeed] = useState<PostSeed>();
  const postGuard = useRef<(() => boolean) | null>(null);
  const beforeLeaveEditor = useRef<(() => Promise<boolean>) | null>(null);
  const registerEditorGuard = useCallback((guard: (() => Promise<boolean>) | null) => { beforeLeaveEditor.current = guard; }, []);
  const registerWorkflowGuard = useCallback((guard: (() => Promise<boolean>) | null) => { beforeLeaveWorkflow.current = guard; }, []);
  const navigateWorkspace = useCallback((next: Workspace) => {
    window.scrollTo(0, 0);
    setWorkspace(next);
    const url = new URL(window.location.href);
    if (next === "studio") url.searchParams.delete("workspace");
    else url.searchParams.set("workspace", next);
    if (next !== "posts") { url.searchParams.delete("post"); setPostSeed(undefined); }
    if (next !== "workflows") { url.searchParams.delete("workflow"); url.searchParams.delete("run"); }
    window.history.replaceState(null, "", url);
  }, []);
  const selectNavigation = useCallback(async (destination: Destination) => {
    if (destination === "usage") { setUsageOpen(true); return; }
    if (destination === workspace) return;
    if (workspace === "posts" && postGuard.current && !postGuard.current()) return;
    if (workspace === "workflows" && beforeLeaveWorkflow.current && !await beforeLeaveWorkflow.current()) return;
    if (workspace === "editor" && beforeLeaveEditor.current && !await beforeLeaveEditor.current()) return;
    navigateWorkspace(destination);
  }, [navigateWorkspace, workspace]);
  const changeMode = useCallback((next: StudioMode) => {
    setMode(next);
    const url = new URL(window.location.href);
    if (next === "carousel" || next === "logo" || next === "audio") url.searchParams.set("mode", next);
    else { url.searchParams.delete("mode"); url.searchParams.delete("carousel"); }
    window.history.replaceState(null, "", url);
  }, []);
  const checkSession = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/auth", { cache: "no-store" });
      if (response.status === 401) { setAuthenticated(false); return; }
      if (!response.ok) return;
      const data = await response.json();
      if (typeof data.authenticated !== "boolean") return;
      setAdminConfigured(data.configured === true);
      setAuthenticated(data.authenticated);
    } catch { /* Retry on focus or next heartbeat. The server still checks every private request. */ }
  }, []);
  const [, setCatalogVersion] = useState(0);
  const catalogRequest = useRef(0);
  const cancelCatalog = useCallback(() => { catalogRequest.current++; }, []);

  const loadCatalog = useCallback(async () => {
    const requestId = ++catalogRequest.current;
    const collected = new Map<string, import("@/models/capabilities/types").ModelCapabilities[]>();
    const providers = ["openrouter", "openai", "higgsfield", "api-market", "apimart", "openuncensored"];
    await Promise.all(providers.flatMap(provider => (provider === "openai" ? ["image"] : ["image", "video"]).map(async mediaType => {
      try {
        const response = await fetch(`/api/catalog?mediaType=${mediaType}&provider=${provider}`, { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        if (requestId !== catalogRequest.current || !Array.isArray(data.models)) return;
        collected.set(`${provider}:${mediaType}`, data.models);
        mergeRuntimeCatalog([...collected.values()].flat());
        setCatalogVersion((version) => version + 1);
      } catch { /* A provider failure must not block other catalogs. */ }
    })));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setNavExpanded(window.localStorage.getItem("open-higgsfield:nav-expanded") === "true");
      const requestedWorkspace = new URLSearchParams(window.location.search).get("workspace");
      if (requestedWorkspace === "posts" || requestedWorkspace === "chat" || requestedWorkspace === "workflows" || requestedWorkspace === "social" || requestedWorkspace === "editor" || requestedWorkspace === "characters" || requestedWorkspace === "companies" || requestedWorkspace === "prompts" || requestedWorkspace === "apis" || requestedWorkspace === "mcps" || requestedWorkspace === "app") setWorkspace(requestedWorkspace);
      const requestedMode = new URLSearchParams(window.location.search).get("mode");
      if (requestedMode === "carousel" || requestedMode === "logo" || requestedMode === "audio") setMode(requestedMode);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const openSocial = () => {
      void selectNavigation("social");
    };
    window.addEventListener("open-higgsfield:open-social", openSocial);
    return () => window.removeEventListener("open-higgsfield:open-social", openSocial);
  }, [selectNavigation]);

  useEffect(() => {
    const openCharacters = () => { void selectNavigation("characters"); };
    window.addEventListener("open-higgsfield:open-characters", openCharacters);
    return () => window.removeEventListener("open-higgsfield:open-characters", openCharacters);
  }, [selectNavigation]);

  useEffect(() => {
    const openCompanies = () => { void selectNavigation("companies"); };
    window.addEventListener("open-higgsfield:open-companies", openCompanies);
    return () => window.removeEventListener("open-higgsfield:open-companies", openCompanies);
  }, [selectNavigation]);

  useEffect(() => {
    const openConnections = () => { void selectNavigation("apis"); };
    window.addEventListener("open-higgsfield:open-connections", openConnections);
    return () => window.removeEventListener("open-higgsfield:open-connections", openConnections);
  }, [selectNavigation]);

  useEffect(() => {
    const openPrompt = (event: Event) => {
      const prompt = (event as CustomEvent<{ prompt?: string }>).detail?.prompt;
      if (!prompt) return;
      navigateWorkspace("studio");
      window.setTimeout(() => window.dispatchEvent(new CustomEvent("open-higgsfield:prompt-selected", { detail: { prompt } })), 0);
    };
    window.addEventListener("open-higgsfield:use-prompt", openPrompt);
    return () => window.removeEventListener("open-higgsfield:use-prompt", openPrompt);
  }, [navigateWorkspace]);

  useEffect(() => {
    const initialCheck = window.setTimeout(checkSession, 0);
    const signedOut = () => setAuthenticated(false);
    window.addEventListener("open-higgsfield:signed-out", signedOut);
    if (authenticated) window.addEventListener("focus", checkSession);
    window.addEventListener("open-higgsfield:auth-updated", checkSession);
    const interval = authenticated ? window.setInterval(checkSession, 60_000) : undefined;
    return () => {
      window.clearTimeout(initialCheck);
      window.clearInterval(interval);
      window.removeEventListener("focus", checkSession);
      window.removeEventListener("open-higgsfield:auth-updated", checkSession);
      window.removeEventListener("open-higgsfield:signed-out", signedOut);
    };
  }, [checkSession, authenticated]);

  useEffect(() => {
    if (!authenticated) return;
    let cancelled = false;
    const refresh = () => { if (!cancelled) void loadCatalog(); };
    const timer = window.setTimeout(() => { void loadCatalog(); }, 0);
    window.addEventListener("open-higgsfield:connections-updated", refresh);
    return () => { cancelled = true; cancelCatalog(); window.clearTimeout(timer); window.removeEventListener("open-higgsfield:connections-updated", refresh); };
  }, [loadCatalog, cancelCatalog, authenticated]);

  if (!authenticated) return <main className="grid min-h-screen place-items-center bg-black p-4 text-white"><AdminAccess initialConfigured={adminConfigured} onReady={() => setAuthenticated(true)} /></main>;

  const viewportWorkspace = workspace === "posts" || workspace === "studio" || workspace === "chat" || workspace === "workflows" || workspace === "social" || workspace === "editor" || workspace === "apis" || workspace === "mcps" || workspace === "app";

  return (
    <div className={`relative bg-black md:pl-[var(--studio-nav)] ${navExpanded ? "[--studio-nav:232px]" : "[--studio-nav:68px]"} ${viewportWorkspace ? "h-dvh overflow-hidden" : "min-h-dvh"}`}>
      <StudioNavigation workspace={workspace} bottomMenu={workspace === "studio" && mode !== "audio"} expanded={navExpanded} onToggle={() => {
        setNavExpanded(!navExpanded);
        window.localStorage.setItem("open-higgsfield:nav-expanded", String(!navExpanded));
      }} onSelect={destination => { void selectNavigation(destination); }} />
      <Suspense fallback={<main className="grid h-dvh place-items-center bg-black text-white"><p>Cargando espacio…</p></main>}>
        {workspace === "app" ? <AppPanel install={install} onBack={() => navigateWorkspace("studio")} /> :
          workspace === "posts" ? <PostsStudio seed={postSeed} guard={postGuard} /> :
          workspace === "chat" ? <TextChatStudio onPost={seed => { setPostSeed(seed); navigateWorkspace("posts"); }} /> : workspace === "workflows" ? <WorkflowStudio onBack={() => navigateWorkspace("studio")} registerBeforeLeave={registerWorkflowGuard} /> :
          workspace === "social" ? <SocialStudio onBack={() => navigateWorkspace("studio")} /> :
          workspace === "characters" ? <CharacterStudio onBack={() => navigateWorkspace("studio")} /> :
          workspace === "companies" ? <CompanyLibrary onBack={() => navigateWorkspace("studio")} /> :
          workspace === "prompts" ? <PromptLibraryStudio onBack={() => navigateWorkspace("studio")} /> :
          workspace === "editor" ? <ImageEditingStudio onBack={() => navigateWorkspace("studio")} registerBeforeLeave={registerEditorGuard} /> :
          workspace === "apis" ? <AdminConnectionsPanel onBack={() => navigateWorkspace("studio")} /> :
          workspace === "mcps" ? <McpServersPanel onBack={() => navigateWorkspace("studio")} /> :
            <div className="relative h-dvh overflow-hidden">
              {mode === "audio" ? <AudioStudio onModeChange={changeMode} /> : <div className="flex h-full flex-col-reverse md:flex-row">
                <CommandBar mode={mode} onModeChange={changeMode} />
                <div className="min-h-0 min-w-0 flex-1 md:peer-data-[collapsed=true]:pt-16">
                  {mode === "logo" ? <LogoResults /> : mode === "carousel" ? <CarouselResults /> : <ResultsGrid key={mode} mode={mode} />}
                </div>
              </div>}
            </div>}
      </Suspense>
      <UsagePanel open={usageOpen} onOpenChange={setUsageOpen} />
    </div>
  );
}
