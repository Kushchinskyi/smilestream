// Public metadata only. No auth, video downloads, TV conversion, database writes or paid APIs.
import fs from "node:fs/promises";
import crypto from "node:crypto";
import { sourceIdentity } from "../src/lib/video-candidates.ts";
const filename = "content/video-process-candidates.json",
  manifest = JSON.parse(await fs.readFile(filename, "utf8"));
await fs.mkdir("candidates.local/link-checks", { recursive: true });
async function check(row) {
  sourceIdentity(row.source_url);
  const cache =
    "candidates.local/link-checks/" +
    crypto.createHash("sha256").update(row.source_identity).digest("hex") +
    ".json";
  if (!process.argv.includes("--refresh")) {
    try {
      return JSON.parse(await fs.readFile(cache, "utf8"));
    } catch {}
  }
  let result;
  try {
    const key = row.source_identity;
    if (key.startsWith("youtube:") || key.startsWith("vimeo:")) {
      const [kind, id] = key.split(":");
      let meta;
      for (const path of [
        "candidates.local/pages/meta-" + kind + "-" + id + ".json",
        "candidates.local/pages/oembed-" + id + ".json",
      ]) {
        try {
          meta = JSON.parse(await fs.readFile(path, "utf8"));
          if (meta.title) break;
        } catch {}
      }
      if (!meta?.title) {
        const endpoint =
          kind === "youtube"
            ? "https://www.youtube.com/oembed?url=" +
              encodeURIComponent(row.source_url) +
              "&format=json"
            : "https://vimeo.com/api/oembed.json?url=" + encodeURIComponent(row.source_url);
        const r = await fetch(endpoint, { signal: AbortSignal.timeout(12000) });
        meta = r.ok ? await r.json() : { error: r.status };
      }
      result = {
        identity: key,
        status: meta.title ? "metadata_available" : "metadata_restricted_or_missing",
        title: meta.title || null,
        author: meta.author_name || null,
        duration: meta.duration || null,
        error: meta.error || null,
        checked_at: new Date().toISOString(),
      };
    } else {
      const direct = /\.mp4(?:\?|$)/i.test(row.source_url);
      const r = await fetch(row.source_url, {
        method: direct ? "HEAD" : "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(12000),
      });
      const type = r.headers.get("content-type");
      await r.body?.cancel();
      result = {
        identity: key,
        status: r.ok
          ? "page_or_headers_available"
          : r.status >= 300 && r.status < 400
            ? "redirect_needs_review"
            : "page_restricted_or_missing",
        http: r.status,
        type,
        checked_at: new Date().toISOString(),
      };
    }
  } catch (e) {
    result = {
      identity: row.source_identity,
      status: "network_check_failed",
      error: e.message,
      checked_at: new Date().toISOString(),
    };
  }
  await fs.writeFile(cache, JSON.stringify(result));
  return result;
}
const checks = [];
let cursor = 0;
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (;;) {
      const i = cursor++;
      if (i >= manifest.candidates.length) return;
      checks[i] = await check(manifest.candidates[i]);
    }
  }),
);
for (let i = 0; i < checks.length; i++) {
  const c = checks[i],
    row = manifest.candidates[i];
  row.link_status = c.status;
  if (c.duration && row.duration_seconds === null) row.duration_seconds = c.duration;
  if (!["metadata_available", "page_or_headers_available"].includes(c.status)) {
    row.relevance_status = "needs_review";
    row.quality_notes += " Автоматична перевірка доступу неповна: " + c.status + ".";
  }
}
await fs.writeFile(filename, JSON.stringify(manifest, null, 2) + "\n");
await fs.writeFile("candidates.local/link-check-summary.json", JSON.stringify(checks, null, 2));
console.log(
  JSON.stringify(
    {
      total: checks.length,
      statuses: checks.reduce((a, c) => ((a[c.status] = (a[c.status] || 0) + 1), a), {}),
      durationKnown: manifest.candidates.filter((c) => c.duration_seconds !== null).length,
    },
    null,
    2,
  ),
);
