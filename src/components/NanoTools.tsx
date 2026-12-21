"use client";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "@/components/ui/dialog";

export const nanoModel = "gemini-nano-banana-3";
export type NanoOptions = {
  operation: "" | "decompose" | "svg" | "upscale";
  size: string;
  count: number;
  prompt: string;
};
export const initialNano: NanoOptions = {
  operation: "",
  size: "2K",
  count: 4,
  prompt: "",
};
const labels = {
  "": "Solo imagen",
  decompose: "Separar en capas",
  svg: "SVG editable",
  upscale: "Ampliar imagen",
};
type Props = {
  value: NanoOptions;
  change: (value: NanoOptions) => void;
  editor?: boolean;
};
export function NanoOptionsPanel({ value, change, editor }: Props) {
  const field =
    "mt-1 min-h-11 w-full rounded-xl border border-white/15 bg-[#191919] p-2.5 text-sm text-white";
  const { operation, size, count, prompt } = value;
  return (
    <div className="space-y-3 text-xs text-white/75">
      <label className="block">
        {editor ? "Acción" : "Después de generar"}
        <select
          className={field}
          value={operation}
          onChange={(e) =>
            change({
              ...value,
              operation: e.target.value as NanoOptions["operation"],
              size: "2K",
            })
          }
        >
          {Object.entries(labels)
            .filter(([id]) => !editor || id)
            .map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
        </select>
      </label>
      {operation && (
        <>
          <div className="flex gap-2">
            <label className="flex-1">
              Resolución
              <select
                className={field}
                value={size}
                onChange={(e) => change({ ...value, size: e.target.value })}
              >
                {(operation === "upscale"
                  ? ["2K", "4K", "8K"]
                  : ["1K", "2K"]
                ).map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            {operation === "decompose" && (
              <label className="flex-1">
                Capas deseadas
                <select
                  className={field}
                  value={count}
                  onChange={(e) =>
                    change({ ...value, count: Number(e.target.value) })
                  }
                >
                  {[3, 4, 5, 6].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {operation !== "upscale" && (
            <label className="block">
              Indicaciones opcionales
              <textarea
                rows={2}
                maxLength={3000}
                placeholder={
                  operation === "svg"
                    ? "Conservar el texto y la paleta"
                    : "Separar personaje, objetos y texto"
                }
                className={field}
                value={prompt}
                onChange={(e) => change({ ...value, prompt: e.target.value })}
              />
            </label>
          )}
          <p className="leading-5 text-amber-100">
            {editor
              ? "Consume créditos de APIMart."
              : "Una solicitud adicional de pago en APIMart para la primera imagen del primer formato. Mantené abierta la app hasta que comience."}{" "}
            {operation === "decompose"
              ? "Puede reservar hasta 7 imágenes. El número final de capas puede variar."
              : "El enlace de descarga es temporal."}
          </p>
        </>
      )}
    </div>
  );
}
export function NanoTools(props: Props) {
  return (
    <Dialog>
      <DialogTrigger className="h-10 shrink-0 rounded-full border border-white/15 px-3 text-xs font-semibold text-brand">
        {props.value.operation ? labels[props.value.operation] : "Capas y SVG"}
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] max-w-sm overflow-y-auto rounded-2xl bg-[#101010] text-white">
        <DialogTitle>Nano Banana 3</DialogTitle>
        <DialogDescription>Salida del generador</DialogDescription>
        <NanoOptionsPanel {...props} />
        <DialogClose className="min-h-11 rounded-xl bg-brand text-sm font-bold text-black">
          Listo
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
export async function processNano(
  options: NanoOptions,
  taskId: string,
  index: number,
) {
  const response = await fetch("/api/images/layers", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify({
      operation: options.operation,
      size: options.size,
      source: { type: "task", taskId, index },
      ...(options.operation === "decompose"
        ? { model: nanoModel, count: options.count }
        : {}),
      ...(options.operation !== "upscale"
        ? { prompt: options.prompt.trim() }
        : {}),
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !(result.url || result.taskId))
    throw new Error(
      result.error || "No se pudo procesar la imagen en APIMart.",
    );
  return result as { url?: string; taskId?: string };
}
