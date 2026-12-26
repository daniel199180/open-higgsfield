import assert from "node:assert/strict";
import test from "node:test";
import config from "../next.config";
import robots from "../src/app/robots";
import { GET as sitemap } from "../src/app/sitemap.xml/route";

test("noindex applies to public pages, protected API responses and static files, without advertising a sitemap", async () => {
    const rules = await config.headers!();
    const global = rules.find(rule => rule.source === "/:path*");
    const directives = global?.headers.find(h => h.key === "X-Robots-Tag")?.value.split(/,\s*/);
    for (const rule of ["noindex", "nofollow", "noimageindex", "nosnippet", "noarchive"]) assert.ok(directives?.includes(rule));
    assert.deepEqual(robots(), { rules: { userAgent: "*", disallow: "/api/" } });
    assert.equal(sitemap().status, 410);
});
