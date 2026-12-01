// Offline SQL preparation only. Execute reviewed batches separately against the intended project.
import fs from "node:fs/promises";
import { candidateSchema, sourceIdentity } from "../src/lib/video-candidates.ts";
const manifest = JSON.parse(await fs.readFile("content/video-process-candidates.json", "utf8"));
const dictionaries = JSON.parse(await fs.readFile("content/video-taxonomy-seed.json", "utf8"));
const live = JSON.parse(
  await fs.readFile("content/video-classification-inventory.json", "utf8"),
).rows;
const existing = new Set(live.map((v) => sourceIdentity(v.url))),
  seen = new Set();
const rows = manifest.candidates;
for (const c of rows) {
  if (!dictionaries.categories.some((x) => x.slug === c.category_slug))
    throw Error("Unknown existing category");
  const key = sourceIdentity(c.source_url);
  if (seen.has(key) || existing.has(key)) throw Error("Duplicate source: " + key);
  seen.add(key);
  candidateSchema.parse({ ...c, category_id: "f02d0000-0000-4000-8000-000000000001" });
  if (c.license_status !== "request_needed" || c.import_status !== "not_imported")
    throw Error("Research batch must not clear rights or import files");
}
await fs.mkdir("candidates.local/batches", { recursive: true });
const inserts = [];
let header = "";
for (let offset = 0; offset < rows.length; offset += 20) {
  const payload = JSON.stringify(rows.slice(offset, offset + 20)).replaceAll("'", "''");
  const sql = `-- Research metadata only. No protected files, videos or playback updates.\nbegin;\nset local lock_timeout='5s';\ndo $$begin if (select count(*) from public.videos)<>25 or (select md5(jsonb_agg(to_jsonb(v) order by id)::text) from public.videos v)<>'1ef26b9529ddaa4238fd33f7165826e9' then raise exception 'Video library changed; inspect before research import';end if;end$$;\ninsert into public.video_candidates(title,description,category_id,source_url,source_name,rights_holder,duration_seconds,quality_notes,verification_basis,relevance_status,license_status)\nselect x->>'title',x->>'description',(select id from public.video_categories where slug=x->>'category_slug'),x->>'source_url',x->>'source_name',x->>'rights_holder',(x->>'duration_seconds')::numeric,x->>'quality_notes',x->>'verification_basis',x->>'relevance_status','request_needed' from jsonb_array_elements('${payload}'::jsonb)x on conflict(source_identity) do nothing;\ncommit;\nselect count(*) candidate_count from public.video_candidates;\n`;
  await fs.writeFile(
    "candidates.local/batches/" + String(offset / 20 + 1).padStart(2, "0") + ".sql",
    sql,
  );
  const start = sql.indexOf("insert into public.video_candidates");
  if (!header) header = sql.slice(0, start);
  inserts.push(sql.slice(start, sql.lastIndexOf("\ncommit;")));
}
await fs.writeFile(
  "candidates.local/all-reviewed.sql",
  header +
    inserts.join("\n") +
    "\ncommit;\nselect count(*) candidate_count from public.video_candidates;\n",
);
console.log({
  candidates: rows.length,
  batches: Math.ceil(rows.length / 20),
  exactLiveSourceDuplicates: 0,
});
