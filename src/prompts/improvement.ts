export const profiles = [
  "image",
  "nano",
  "gpt-image",
  "flux",
  "video",
  "edit",
  "carousel",
  "logo",
] as const;
export type Profile = (typeof profiles)[number];

export function promptProfile(mode: string, model = ""): Profile {
  if (
    mode === "carousel" ||
    mode === "video" ||
    mode === "edit" ||
    mode === "logo"
  )
    return mode;
  if (/nano.?banana|gemini/i.test(model)) return "nano";
  if (/gpt.?image/i.test(model)) return "gpt-image";
  if (/flux/i.test(model)) return "flux";
  return "image";
}
