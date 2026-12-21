// The studio is private. Never cache page contents, API responses or user files.
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
    const request = event.request;
    if (request.mode !== "navigate" || request.method !== "GET") return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin || !["/", "/es", "/es/"].includes(url.pathname)) return;
    event.respondWith(fetch(request).catch(() => new Response(`<!doctype html>
<html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>OpenCreativity · Sin conexión</title>
<style>body{background:#090909;color:white;font:16px system-ui;display:grid;place-items:center;margin:0;min-height:100dvh}main{max-width:320px;padding:24px}p{color:#bbb;line-height:1.5}a{display:inline-block;background:#10ccf2;color:#06151c;padding:14px 22px;border-radius:14px;text-decoration:none;font-weight:700}</style>
<main><strong>OpenCreativity</strong><h1>Sin conexión</h1><p>Conectate a internet para abrir el estudio y acceder a tus archivos.</p><a href="">Volver a intentar</a></main></html>`,
        { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } })));
});

self.addEventListener("push", event => {
    const data = event.data?.json() ?? {};
    event.waitUntil(self.registration.showNotification("OpenCreativity", {
        body: data.body || "Tu generación está lista.", tag: data.tag, icon: "/app-180.png",
    }));
});
self.addEventListener("notificationclick", event => {
    event.notification.close();
    event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(windows => {
        const studio = windows.find(client => new URL(client.url).pathname === "/es");
        return studio ? studio.focus() : self.clients.openWindow("/es");
    }));
});
