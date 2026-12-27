"use client";

import { useState } from "react";
import useSWR from "swr";
import { Loader2, Sparkles, Undo2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { TextModel } from "@/chat/types";
import type { Profile } from "@/prompts/improvement";

const modelKey = "open-higgsfield:prompt-improver-model";
async function loadModels(url: string): Promise<{ models: TextModel[] }> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error();
  return response.json();
}

export function TextModelPicker({
  value,
  onChange,
  optional = false,
  disabled = false,
}: {
  value: string;
  onChange: (id: string) => void;
  optional?: boolean;
  disabled?: boolean;
}) {
  const {
    data: catalog,
    error,
    isLoading,
    mutate,
  } = useSWR("/api/chat/models", loadModels, { revalidateOnFocus: false });
  const data = catalog?.models;
  const missing = value && !data?.some((m) => m.id === value);
  return (
    <div className="min-w-0 space-y-2">
      <label className="block text-xs text-white/75">
        Modelo de texto
        <select
          disabled={disabled || isLoading}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="mt-2 block h-11 w-full min-w-0 truncate rounded-xl border border-white/15 bg-[#181818] px-3 text-sm text-white"
        >
          <option value="">
            {isLoading
              ? "Cargando modelos…"
              : optional
                ? "Desactivado"
                : "Elegí un modelo"}
          </option>
          {missing && (
            <option disabled value={value}>
              Modelo no disponible
            </option>
          )}
          {data?.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label} · {m.provider}
            </option>
          ))}
        </select>
      </label>
      {!isLoading && (error || !data?.length || missing) && (
        <p className="text-xs text-amber-200">
          Revisá las conexiones de texto en APIs.{" "}
          <button
            type="button"
            onClick={() => void mutate()}
            className="underline"
          >
            Actualizar
          </button>
        </p>
      )}
    </div>
  );
}

async function requestImprovement(
  prompt: string,
  modelId: string,
  profile: Profile,
  limit: number,
): Promise<string> {
  const response = await fetch("/api/prompts/improve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt,
      modelId,
      profile,
      limit: Math.min(limit, 20000),
    }),
  }).catch(() => {
    throw new Error(
      "No hubo conexión con el mejorador. Se conservó el original.",
    );
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.prompt)
    throw new Error(
      result.error || "No se pudo mejorar el prompt. Se conservó el original.",
    );
  return result.prompt;
}

export function usePromptImprover(
  value: string,
  change: (text: string) => void,
  profile: Profile,
  limit: number,
  disabled: boolean,
) {
  const [model, setModel] = useState(() => {
    try {
      return localStorage.getItem(modelKey) ?? "";
    } catch {
      return "";
    }
  });
  const [automatic, setAutomatic] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [proposal, setProposal] = useState<{ before: string; after: string }>();
  const [applied, setApplied] = useState<{ before: string; after: string }>();
  const current = applied && value === applied.after ? applied : undefined;
  const active = automatic && !!model;
  async function prepare(raw: string) {
    if (!active || !raw.trim() || raw === current?.after) return raw;
    return requestImprovement(raw, model, profile, limit);
  }
  async function preview() {
    if (busy || disabled || !model || !value.trim()) return;
    setBusy(true);
    setError("");
    setProposal(undefined);
    try {
      setProposal({
        before: value,
        after: await requestImprovement(value, model, profile, limit),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo mejorar el texto.");
    } finally {
      setBusy(false);
    }
  }
  const controls = (
    <div className="flex flex-wrap items-center gap-x-3 text-xs">
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          setOpen(next);
          setProposal(undefined);
          setError("");
        }}
      >
        <DialogTrigger
          type="button"
          disabled={disabled}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl px-2 font-semibold text-brand hover:bg-brand/10 disabled:opacity-50"
        >
          <Sparkles size={16} />
          {active ? "Mejora automática activa" : "Mejorar con IA"}
        </DialogTrigger>
        {open && (
          <DialogContent
            overlayClassName="z-[90] bg-black/70"
            className="z-[91] max-h-[88dvh] min-w-0 grid-cols-1 overflow-y-auto rounded-2xl bg-[#101010] p-5 text-white sm:max-w-lg"
          >
            <DialogTitle>Mejorar con IA</DialogTitle>
            <DialogDescription className="text-white/70">
              Solo se envía el texto de este campo. La marca, los personajes y
              los adjuntos se incorporan después. Cada mejora puede consumir
              créditos de texto.
            </DialogDescription>
            <TextModelPicker
              value={model}
              disabled={busy}
              onChange={(id) => {
                setModel(id);
                setAutomatic(false);
                setProposal(undefined);
                setError("");
                try {
                  localStorage.setItem(modelKey, id);
                } catch {
                  /* Session only. */
                }
              }}
            />
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-5 accent-brand"
                disabled={busy || !model}
                checked={active}
                onChange={(e) => setAutomatic(e.target.checked)}
              />
              Mejorar automáticamente al generar en este panel
            </label>
            <div className="min-w-0">
              <p className="mb-2 text-xs text-white/60">Original</p>
              <p className="max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-white/5 p-3">
                {value || "Escribí un prompt para ver una propuesta."}
              </p>
            </div>
            {proposal && proposal.before === value && (
              <label className="text-xs text-brand">
                Propuesta editable
                <textarea
                  value={proposal.after}
                  maxLength={limit}
                  onChange={(e) =>
                    setProposal({ ...proposal, after: e.target.value })
                  }
                  rows={5}
                  className="mt-2 w-full resize-y rounded-xl border border-brand/40 bg-black p-3 text-base text-white"
                />
              </label>
            )}
            {error && (
              <p role="alert" className="text-sm text-amber-200">
                {error}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !model || !value.trim()}
                className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 px-3 font-semibold disabled:opacity-40"
                onClick={() => void preview()}
              >
                {busy ? (
                  <Loader2 className="animate-spin" size={18} />
                ) : (
                  <Sparkles size={16} />
                )}
                {busy
                  ? "Mejorando…"
                  : proposal
                    ? "Otra versión"
                    : "Ver propuesta"}
              </button>
              {proposal && proposal.before === value && (
                <button
                  type="button"
                  disabled={!proposal.after.trim() || busy}
                  className="min-h-11 flex-1 rounded-xl bg-brand px-3 font-bold text-black"
                  onClick={() => {
                    setApplied({
                      before: current?.before ?? value,
                      after: proposal.after,
                    });
                    change(proposal.after);
                    setOpen(false);
                  }}
                >
                  Usar propuesta
                </button>
              )}
            </div>
          </DialogContent>
        )}
      </Dialog>
      {current && (
        <button
          type="button"
          disabled={disabled}
          className="flex min-h-11 items-center gap-1 text-white/75"
          onClick={() => {
            change(current.before);
            setApplied(undefined);
            setAutomatic(false);
          }}
        >
          <Undo2 size={14} />
          Restaurar original
        </button>
      )}
    </div>
  );
  return {
    prepare,
    controls,
    active,
    improved: !!current,
    original: current?.before ?? value,
  };
}
