import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import type { CanonicalMediaInputs } from "../src/models/canonical";
import type { ModelCapabilities } from "../src/models/capabilities/types";

test("Studio extensions with local fixtures", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "higis-features-"));
  process.env.OPEN_HIGGSFIELD_STORAGE_DIR = dir;
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const png = await sharp({
    create: { width: 256, height: 256, channels: 4, background: "red" },
  })
    .png()
    .toBuffer();
  await t.test(
    "MCP library ownership and combined visual references",
    async () => {
      const { callLibrary, applyLibrary, libraryTools } =
        await import("../src/lib/mcp-library");
      const { initStore, setTask } = await import("../src/lib/task-store");
      assert.deepEqual(libraryTools.map(tool => tool.name).sort(), [
        "create_character", "create_design_system", "list_characters", "list_design_systems", "upload_image",
      ]);
      const owner = { id: crypto.randomUUID() },
        other = { id: crypto.randomUUID() };
      await initStore();
      const filename = path.join(dir, "image.png");
      await fs.writeFile(filename, png);
      setTask({
        task_id: "fixture",
        model_id:"fixture", created_at:new Date().toISOString(),
        reuse_state: { mcpServerId: owner.id },
        result_paths: [filename],
        events: [],
        _done: true,
        status: "COMPLETED",
        media_type: "image",
      } as Parameters<typeof setTask>[0]);
      const references = [{ task_id: "fixture" }];
      const brand = await callLibrary(owner, "create_design_system", {
        name: "Prisma",
        primary_color: "#abcdef",
        secondary_color: "#ffee00",
        accent_color: "#003355",
        logos: references,
      });
      const character = {
        name: "Leo",
        description: "Short curly brown hair",
        references,
        design_system_id: brand.design_system_id,
      };
      await assert.rejects(callLibrary(other, "create_character", character));
      const saved = await callLibrary(owner, "create_character", character);
      assert.ok(saved.character_id && brand.design_system_id);
      assert.deepEqual(await callLibrary(other, "list_characters", {}), {
        characters: [],
      });
      assert.deepEqual(await callLibrary(other, "list_design_systems", {}), {
        design_systems: [],
      });
      assert.equal(
        (
          await callLibrary(
            { ...other, sharedLibrary: true },
            "list_characters",
            {},
          )
        ).characters?.length,
        1,
      );
      const ids = {
        character_id: saved.character_id,
        design_system_id: brand.design_system_id,
      };
      const cap = {
        provider: "apimart",
        provider_model_id: "gemini-nano-banana-3",
        media_slots: [
          {
            id: "input_references",
            kind: "image",
            type: "reference",
            multiple: true,
          },
        ],
      } as ModelCapabilities;
      const params = { model_id: "test", prompt: "Portrait" };
      const media: CanonicalMediaInputs = {};
      await assert.rejects(applyLibrary(other, ids, cap, params, media, false));
      await applyLibrary(owner, ids, cap, params, media, false);
      assert.match(params.prompt, /curly brown hair/);
      assert.match(params.prompt, /#abcdef/i);
      assert.equal(media.images?.input_references.length, 2);
      await applyLibrary(
        owner,
        ids,
        cap,
        { model_id: "test", prompt: "Walk" },
        media,
        true,
      );
      assert.equal(media.reference_images?.length, 2);
    },
  );
  await t.test("Nano layers use returned order and alpha bounds", async () => {
    const { nanoRequest, parseLayerDecomposition, fitLayerToBounds } =
      await import("../src/lib/image-layers");
    const request = nanoRequest(png, "decompose", "1K", "objects", 5);
    assert.match("prompt" in request ? request.prompt ?? "" : "", /5 separate/);
    assert.equal("background" in request, false);
    assert.equal(nanoRequest(png, "svg", "4K", "").resolution, "2K");
    assert.equal(nanoRequest(png, "upscale", "8K", "").resolution, "8K");
    const urls = [
      "https://example.org/base.png",
      "https://example.org/front.png",
    ];
    const parsed = parseLayerDecomposition(
      {
        data: {
          result: {
            images: urls.map((url) => ({
              url: [url],
              layer_decomposition: true,
            })),
          },
        },
      },
      300,
      300,
      request.model,
    );
    assert.deepEqual(parsed?.urls, urls);
    const image = await sharp(png)
      .extend({
        top: 10,
        bottom: 34,
        left: 20,
        right: 24,
        background: "#00000000",
      })
      .png()
      .toBuffer();
    const result = await fitLayerToBounds(image, parsed!.layers[1], 300, 300);
    assert.deepEqual(result.boundingBox.absolute, [20, 10, 276, 266]);
  });
  await t.test(
    "Private push settings persist and reject untrusted endpoints",
    async () => {
      const { configurePush, subscriptionSchema } =
        await import("../src/lib/push-notifications");
      const device = {
        endpoint: "https://web.push.apple.com/abc",
        keys: { p256dh: "A".repeat(87), auth: "B".repeat(22) },
      };
      assert.ok(subscriptionSchema.safeParse(device).success);
      assert.ok(
        !subscriptionSchema.safeParse({
          ...device,
          endpoint: "https://web.push.apple.com.evil.invalid/test",
        }).success,
      );
      const key = (await configurePush("status")).publicKey;
      assert.deepEqual(await configurePush("enable", device), {
        enabled: true,
        publicKey: key,
      });
      assert.ok((await configurePush("status", device)).enabled);
      assert.ok(!(await configurePush("disable", device)).enabled);
    },
  );
});
