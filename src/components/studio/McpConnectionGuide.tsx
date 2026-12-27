"use client";

import { useState } from "react";
import { BookOpen, Check, Clipboard, ExternalLink } from "lucide-react";

const clients = ["General", "Claude", "Claude Code", "Claude de escritorio", "Codex", "ChatGPT"] as const;
type Client = (typeof clients)[number];
const test = "Usa list_models en OpenCreativity para mostrar los modelos disponibles. No generes contenido.";
const shell = "read -rs OPENCREATIVITY_TOKEN && export OPENCREATIVITY_TOKEN";
const claudeHelp =
    "https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp";
const docs: Record<Client, string> = {
    General: "https://modelcontextprotocol.io/specification/2025-06-18/basic/transports",
    Claude: claudeHelp,
    "Claude Code": "https://code.claude.com/docs/en/mcp",
    "Claude de escritorio": claudeHelp,
    Codex: "https://developers.openai.com/codex/mcp",
    ChatGPT: "https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt",
};

function Snippet({ value, label }: { value: string; label: string }) {
    const [state, setState] = useState("");
    async function copy() {
        try {
            await navigator.clipboard.writeText(value);
            setState("Copiado");
        } catch {
            setState("Selecciona y copia el texto manualmente.");
        }
        window.setTimeout(() => setState(""), 2200);
    }
    return (
        <div className="my-3 min-w-0 rounded-xl border border-white/10 bg-black/40 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-white/60">
                {label}
                <button
                    type="button"
                    onClick={copy}
                    aria-label={`Copiar ${label}`}
                    className="inline-flex items-center gap-1.5 text-brand hover:underline"
                >
                    {state === "Copiado" ? <Check size={14} /> : <Clipboard size={14} />}
                    <span aria-live="polite">{state || "Copiar"}</span>
                </button>
            </div>
            <pre className="select-all whitespace-pre-wrap text-xs leading-5 text-white/90 [overflow-wrap:anywhere]">
                {value}
            </pre>
        </div>
    );
}

function Steps({ client, url }: { client: Client; url: string }) {
    const config = { type: "http", url, headers: { Authorization: "Bearer ${OPENCREATIVITY_TOKEN}" } };
    const terminal = (
        <>
            En Bash o Zsh ejecuta esta línea por separado antes de abrir el cliente. Pega el token cuando el terminal
            espere y pulsa Enter. El valor queda en esa sesión sin mostrarse ni entrar en el historial.
            <Snippet label="Variable de sesión" value={shell} />
        </>
    );
    const bearer = (
        <>
            En el método de inicio de sesión elige <strong>API key</strong>. Pega solo el token MCP. En{" "}
            <strong>Send as</strong> selecciona <strong>Authorization: Bearer</strong>. Claude añade el prefijo.
        </>
    );
    switch (client) {
        case "General":
            return (
                <>
                    <li>
                        En Servidores MCP escribe un nombre, elige el alcance y pulsa Crear MCP. Para un servidor
                        anterior, pulsa Conectar. Copia la URL completa. Los clientes en la nube necesitan una dirección
                        HTTPS pública. Una dirección local solo funciona desde equipos que puedan alcanzarla.
                    </li>
                    <li>
                        Guarda el token MCP en un gestor de contraseñas al crearlo. Es distinto de la clave de tu
                        proveedor. Nunca lo pegues en el chat, la URL ni un repositorio.
                    </li>
                    <li>
                        Selecciona Streamable HTTP con autenticación Bearer. Si el cliente pide una cabecera manual,
                        sustituye TU_TOKEN_MCP en este ejemplo. También puedes usar X-MCP-Token u
                        ocp-apim-subscription-key con el token sin prefijo. Usa una sola cabecera.
                        <Snippet
                            label="Ejemplo HTTP"
                            value={JSON.stringify({ url, headers: { Authorization: "Bearer TU_TOKEN_MCP" } }, null, 2)}
                        />
                    </li>
                    <li>
                        Conecta y actualiza las herramientas. Con list_models puedes buscar por nombre y tipo. Para
                        generar usa generate_image o generate_video y consulta get_generation con el task_id recibido.
                        Evita repetir la generación mientras esperas. Los enlaces de descarga duran una hora.
                    </li>
                    <li>
                        Para subir una foto sin URL, usa upload_image con el archivo en Base64 (hasta 12 MiB).
                        Usa el image_id devuelto en input_image_id o reference_image_ids del mismo MCP.
                        También puedes incluirlo en references de create_character o logos de create_design_system.
                    </li>
                    <li>
                        Si tienes que cambiar el acceso de un servidor anterior, pulsa Editar, ajusta las APIs o
                        desmarca la selección limitada y guarda. Conserva la URL y el token. Actualiza las herramientas
                        en el cliente.
                    </li>
                    <li>
                        Un 401 indica que debes comprobar el token y el estado del MCP. Un 405 al abrir la URL es normal
                        porque el servicio espera POST. Ante un 429 espera antes de consultar de nuevo. Si renuevas el
                        token, actualízalo en cada cliente.
                    </li>
                </>
            );
        case "Claude":
            return (
                <>
                    <li>
                        En claude.ai abre{" "}
                        <strong>Configuración → Conectores → + Añadir → Añadir conector personalizado</strong>. En Team
                        o Enterprise, el propietario debe agregarlo primero en los ajustes de la organización.
                    </li>
                    <li>Pega la URL MCP completa, pulsa Continuar y confirma el nombre OpenCreativity.</li>
                    <li>{bearer}</li>
                    <li>
                        Pulsa Añadir y, si aparece, Conectar. En un chat nuevo abre <strong>+ → Conectores</strong> y
                        activa OpenCreativity. Un token compartido otorga los mismos permisos a todos sus usuarios.
                    </li>
                </>
            );
        case "Claude de escritorio":
            return (
                <>
                    <li>
                        Abre Claude Desktop con la misma cuenta que usas en la web. En{" "}
                        <strong>Configuración → Conectores</strong> busca OpenCreativity. Si ya está conectado, pasa al
                        último paso.
                    </li>
                    <li>
                        Elige <strong>+ Añadir → Añadir conector personalizado</strong>, pega la URL pública del
                        servidor, continúa y confirma el nombre. Este conector remoto se comunica desde la nube de
                        Claude, incluso en escritorio.
                    </li>
                    <li>
                        {bearer} Pulsa Añadir. Si la aplicación no ofrece ese método, configura el conector desde
                        claude.ai y vuelve a abrir la aplicación con la misma cuenta.
                    </li>
                    <li>
                        Abre un chat, pulsa <strong>+ → Conectores</strong> y habilita OpenCreativity. Si el equipo
                        gestiona tus conectores, pide al propietario que lo habilite.
                    </li>
                </>
            );
        case "Claude Code":
            return (
                <>
                    <li>{terminal}</li>
                    <li>
                        Desde el directorio de tu proyecto crea o edita <code>.mcp.json</code>. Si ya existe, agrega la
                        entrada opencreativity dentro de mcpServers y conserva las demás. Deja la referencia a la
                        variable tal como está.
                        <Snippet
                            label=".mcp.json"
                            value={JSON.stringify({ mcpServers: { opencreativity: config } }, null, 2)}
                        />
                    </li>
                    <li>
                        Inicia <code>claude</code> en esa terminal, revisa el destino y aprueba el servidor del
                        proyecto. Usa <code>/mcp</code> para comprobar la conexión. Desde la terminal también puedes
                        usar <code>claude mcp get opencreativity</code>.
                    </li>
                    <li>
                        En cada nueva sesión de terminal vuelve a cargar la variable antes de abrir Claude Code. Revisa
                        el destino si alguien cambia el archivo del proyecto.
                    </li>
                </>
            );
        case "Codex":
            return (
                <>
                    <li>
                        En la aplicación abre <strong>Configuración → Servidores MCP → Añadir servidor</strong>. Elige
                        Streamable HTTP, escribe opencreativity y pega la URL. Si aparece el campo de variable de token
                        Bearer, escribe <code>OPENCREATIVITY_TOKEN</code>.
                    </li>
                    <li>
                        Si usas la CLI o prefieres el archivo, agrega esta sección una sola vez en{" "}
                        <code>~/.codex/config.toml</code>. Conserva las demás secciones.
                        <Snippet
                            label="config.toml"
                            value={`[mcp_servers.opencreativity]\nurl = "${url}"\nbearer_token_env_var = "OPENCREATIVITY_TOKEN"`}
                        />
                    </li>
                    <li>
                        {terminal}La variable debe estar disponible para el proceso de Codex. Para la CLI inicia{" "}
                        <code>codex</code> desde la misma terminal. Para escritorio configura la variable en el entorno
                        de la aplicación y reiníciala. Una variable de la terminal puede no llegar a una app abierta
                        desde el Dock.
                    </li>
                    <li>
                        Guarda, reinicia Codex y consulta <code>/mcp</code> o ejecuta <code>codex mcp list</code> en la
                        terminal.
                    </li>
                </>
            );
        case "ChatGPT":
            return (
                <>
                    <li>
                        ChatGPT web requiere una conexión OAuth para este MCP protegido. El token fijo del estudio no
                        funciona como secreto de cliente OAuth. Comprueba que tu cuenta permita añadir servidores
                        personalizados. Mantén la autenticación activada.
                    </li>
                    <li>
                        Usa una pasarela OAuth de confianza. Por ejemplo, en{" "}
                        <a
                            className="text-brand underline"
                            href="https://docs.arcade.dev/en/operate/governance/remote-mcp-servers"
                            target="_blank"
                            rel="noreferrer"
                        >
                            Arcade
                        </a>
                        , abre un proyecto privado y elige <strong>MCP Servers → Add Server → Remote</strong>. Pega la
                        URL de OpenCreativity en URI. La pasarela podrá usar el token y procesar solicitudes y
                        resultados. Dedícale un MCP independiente con permisos limitados.
                    </li>
                    <li>
                        En Advanced settings guarda el token como secreto <code>OPENCREATIVITY_TOKEN</code> en Header
                        secrets. En Custom headers crea la cabecera <code>X-MCP-Token</code> con este valor. Guarda y
                        comprueba que se descubran las herramientas.
                        <Snippet label="Referencia al secreto" value={"${secret:OPENCREATIVITY_TOKEN}"} />
                    </li>
                    <li>
                        Crea una{" "}
                        <a
                            className="text-brand underline"
                            href="https://docs.arcade.dev/en/get-started/mcp-clients/chatgpt"
                            target="_blank"
                            rel="noreferrer"
                        >
                            pasarela MCP
                        </a>{" "}
                        con esas herramientas, restringe quién puede usarla y copia su URL HTTPS. Desactiva reintentos
                        automáticos de generación si están configurados.
                    </li>
                    <li>
                        En ChatGPT web entra en <strong>Plugins → + → Añadir servidor MCP personalizado</strong>.
                        Introduce OpenCreativity y la URL de la pasarela. Selecciona OAuth, revisa los permisos y crea
                        el plugin. En interfaces anteriores busca <strong>Configuración → Apps → Crear</strong>.
                    </li>
                    <li>
                        Instálalo, abre una conversación nueva, escribe @ y elige el plugin. Inicia sesión en la
                        pasarela. Comprueba las herramientas antes de aprobar cualquier generación de pago.
                    </li>
                </>
            );
    }
}

export function McpConnectionGuide({ endpoint }: { endpoint?: string }) {
    const [client, setClient] = useState<Client>("General");
    return (
        <section
            id="mcp-guide"
            className="min-w-0 scroll-mt-20 xl:scroll-mt-4 rounded-3xl border border-white/10 bg-[#111] p-5 sm:p-6"
        >
            <h2 className="flex items-center gap-2 text-lg font-semibold">
                <BookOpen size={19} className="text-brand" />
                Cómo conectar tu MCP
            </h2>
            <div className="my-4 flex flex-wrap gap-2" role="group" aria-label="Cliente MCP">
                {clients.map((item) => (
                    <button
                        key={item}
                        type="button"
                        aria-pressed={item === client}
                        onClick={() => setClient(item)}
                        className="rounded-full border border-white/15 px-3 py-2 text-xs font-medium text-white/70 hover:bg-white/10 aria-pressed:border-brand aria-pressed:bg-brand/15 aria-pressed:text-white"
                    >
                        {item}
                    </button>
                ))}
            </div>
            {endpoint ? (
                <Snippet label="URL MCP" value={endpoint} />
            ) : (
                <p className="mb-4 text-sm text-amber-200">
                    Crea un MCP o abre uno existente para completar los ejemplos con su URL.
                </p>
            )}
            <ol className="list-decimal space-y-3 pl-5 text-sm leading-6 text-white/75 marker:font-semibold marker:text-brand [overflow-wrap:anywhere]">
                <Steps client={client} url={endpoint ?? "https://tu-dominio/api/mcp/ID_DEL_SERVIDOR"} />
            </ol>
            <Snippet label="Prueba sin generar" value={test} />
            <a
                href={docs[client]}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-brand hover:underline"
            >
                Documentación oficial <ExternalLink size={13} />
            </a>
        </section>
    );
}
