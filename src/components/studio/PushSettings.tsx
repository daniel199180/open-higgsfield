"use client";
import { useEffect, useState } from "react";

async function request(action: string, device: PushSubscription | null) {
  const res = await fetch("/api/notifications", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, device }),
  });
  if (!res.ok) throw new Error();
  return res.json();
}

export function PushSettings({ installed }: { installed: boolean }) {
  const [manager, setManager] = useState<PushManager>();
  const [key, setKey] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (
      !(
        "Notification" in window &&
        "PushManager" in window &&
        "serviceWorker" in navigator
      ) ||
      (!installed && /iPhone|iPad|iPod/.test(navigator.userAgent))
    )
      return;
    navigator.serviceWorker.ready
      .then(async ({ pushManager }) => {
        const data = await request(
          "status",
          await pushManager.getSubscription(),
        );
        setManager(pushManager);
        setKey(data.publicKey);
        setEnabled(data.enabled);
      })
      .catch(() =>
        setMessage(
          "No se pudo consultar el servicio de avisos. Volvé a abrir la app.",
        ),
      );
  }, [installed]);
  async function change(test = false) {
    if (!manager) return;
    setBusy(true);
    setMessage("");
    try {
      if (!enabled && (await Notification.requestPermission()) !== "granted") {
        setMessage(
          "Permití notificaciones para OpenCreativity en los ajustes del dispositivo.",
        );
        return;
      }
      let sub = await manager.getSubscription();
      if (test) {
        await request("test", sub);
        setMessage("Aviso de prueba enviado.");
      } else if (enabled) {
        if (sub) await request("disable", sub);
        setEnabled(false);
        await sub?.unsubscribe();
      } else {
        const applicationServerKey = Uint8Array.from(
          atob(key.replace(/-/g, "+").replace(/_/g, "/")),
          (c) => c.charCodeAt(0),
        );
        sub ??= await manager.subscribe({
          userVisibleOnly: true,
          applicationServerKey,
        });
        await request("enable", sub);
        setEnabled(true);
      }
    } catch {
      setMessage(
        "No se pudo completar la operación. Revisá los permisos y tu conexión.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mt-7 border-t border-white/10 pt-6">
      <div className="flex items-center justify-between gap-4">
        <h3 className="font-semibold">Avisos de generación</h3>
        {manager && (
          <button
            role="switch"
            aria-label="Avisos de generación"
            aria-checked={enabled}
            disabled={busy}
            onClick={() => void change()}
            className="flex h-11 w-14 items-center disabled:opacity-50"
          >
            <span
              className={
                "w-full rounded-full p-1 " +
                (enabled ? "bg-brand" : "bg-white/25")
              }
            >
              <span
                className={
                  "block size-6 rounded-full bg-white transition-transform " +
                  (enabled ? "translate-x-6" : "")
                }
              />
            </span>
          </button>
        )}
      </div>
      <p className="mt-2 text-sm leading-6 text-white/65">
        {manager
          ? "Recibí un aviso en este dispositivo cuando el estudio termine una imagen, un video o una separación de capas, incluso con la app cerrada."
          : "En iPhone necesitás iOS 16.4 o posterior. Abrí la app desde la pantalla de inicio para activar los avisos."}
      </p>
      {enabled && (
        <button
          disabled={busy}
          onClick={() => void change(true)}
          className="min-h-11 text-sm font-semibold text-brand"
        >
          Enviar aviso de prueba
        </button>
      )}
      <p role="status" className="text-sm text-white/80">
        {message}
      </p>
    </section>
  );
}
