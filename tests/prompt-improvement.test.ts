import assert from "node:assert/strict";
import test from "node:test";
import {
  improvePrompt,
  improvementSchema,
  ImprovementError,
} from "../src/prompts/improve-server";
import { promptProfile } from "../src/prompts/improvement";

const base = {
  prompt: "Anuncio de café «Oferta» 20% @cafeteria",
  modelId: "demo",
  profile: "nano" as const,
  limit: 3000,
};

test("Improvement accepts only the user field and bounded control parameters", async () => {
  for (const key of [
    "brand",
    "character",
    "context",
    "references",
    "history",
    "attachments",
    "system",
    "negative_prompt",
  ]) {
    assert.equal(
      improvementSchema.safeParse({ ...base, [key]: "private" }).success,
      false,
    );
  }
  assert.equal(promptProfile("image", "google/gemini-nano-banana-3"), "nano");
  assert.equal(promptProfile("edit", "google/gemini-nano-banana-3"), "edit");
  assert.equal(
    await improvePrompt(base, async (_, system, text) => {
      assert.equal(text, base.prompt);
      assert.ok(!system.includes(base.prompt));
      return text + " con luz cálida";
    }),
    base.prompt + " con luz cálida",
  );
});

test("Reject unsafe rewrites without exposing provider diagnostics or repeating the call", async () => {
  for (const response of [
    "",
    base.prompt.replace("20%", "10%"),
    base.prompt.replace("Oferta", "Regalo"),
    base.prompt.replace("@cafeteria", "@otra"),
    base.prompt + " 2x1",
    base.prompt + "a".repeat(901),
  ]) {
    await assert.rejects(
      improvePrompt(base, async () => response),
      ImprovementError,
    );
  }
  let calls = 0;
  await assert.rejects(
    improvePrompt(base, async () => {
      calls++;
      throw new Error("secret");
    }),
    (e) => e instanceof ImprovementError && !e.message.includes("secret"),
  );
  assert.equal(calls, 1);
});
