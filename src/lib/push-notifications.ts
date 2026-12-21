import "server-only";
import path from "node:path";
import * as webpush from "web-push";
import { z } from "zod";
import {
  atomicJson,
  readJson,
  SECURITY_DIR,
  withSecurityLock,
} from "./security-store";

const file = path.join(SECURITY_DIR, "web-push.json");
export const subscriptionSchema = z.object({
  endpoint: z
    .string()
    .url()
    .max(4096)
    .refine((value) => {
      const url = URL.parse(value);
      if (!url) return false;
      return (
        url.protocol === "https:" &&
        !url.port &&
        !url.username &&
        !url.password &&
        [
          "web.push.apple.com",
          "fcm.googleapis.com",
          "updates.push.services.mozilla.com",
        ].includes(url.hostname)
      );
    }),
  keys: z.object({
    auth: z.string().regex(/^[\w-]{22}$/),
    p256dh: z.string().regex(/^[\w-]{87}$/),
  }),
});
type Subscription = z.infer<typeof subscriptionSchema>;
type State = {
  keys: ReturnType<typeof webpush.generateVAPIDKeys>;
  devices: Subscription[];
};

export async function configurePush(
  action: "enable" | "disable" | "status",
  device?: Subscription,
) {
  return withSecurityLock("web-push", async () => {
    const saved = await readJson<State>(file);
    const state: State = saved ?? {
      keys: webpush.generateVAPIDKeys(),
      devices: [],
    };
    if (device && action !== "status") {
      state.devices = state.devices.filter(
        (item) => item.endpoint !== device.endpoint,
      );
      if (action === "enable") {
        if (state.devices.length >= 32) throw new Error("ERR_DEVICE_LIMIT");
        state.devices.push(device);
      }
    }
    if (!saved || action !== "status") await atomicJson(file, state);
    return {
      publicKey: state.keys.publicKey,
      enabled: state.devices.some(
        (item) =>
          item.endpoint === device?.endpoint &&
          item.keys.auth === device.keys.auth,
      ),
    };
  });
}

async function send(
  state: State,
  device: Subscription,
  body: string,
  tag: string,
) {
  try {
    const origin = process.env.OPEN_HIGGSFIELD_APP_ORIGIN;
    await webpush.sendNotification(device, JSON.stringify({ body, tag }), {
      vapidDetails: {
        ...state.keys,
        subject: origin?.startsWith("https://")
          ? new URL(origin).origin
          : "mailto:admin@localhost",
      },
      TTL: 3600,
      timeout: 8000,
      urgency: "high",
    });
  } catch (error) {
    if ([404, 410].includes((error as { statusCode: number }).statusCode))
      await configurePush("disable", device);
    throw error;
  }
}

export async function testPush(device: Subscription) {
  const state = await readJson<State>(file);
  const saved = state?.devices.find(
    (item) =>
      item.endpoint === device.endpoint && item.keys.auth === device.keys.auth,
  );
  if (!state || !saved) throw new Error("ERR_INVALID_BODY");
  await send(
    state,
    saved,
    "Ya podés recibir avisos en este dispositivo.",
    "test",
  );
}

export function notifyCompleted(id: string, kind: string) {
  void readJson<State>(file)
    .then(async (state) => {
      if (!state) return;
      const body =
        kind === "video"
          ? "Tu video está listo."
          : kind === "layers"
            ? "Tus capas están listas."
            : "Tu imagen está lista.";
      await Promise.allSettled(
        state.devices.map((device) => send(state, device, body, id)),
      );
    })
    .catch(() => console.warn("No se pudieron procesar los avisos."));
}
