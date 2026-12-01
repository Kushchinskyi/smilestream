import { it, expect } from "vitest";
import manifest from "../../content/video-process-candidates.json";
import inventory from "../../content/video-classification-inventory.json";
import dictionaries from "../../content/video-taxonomy-seed.json";
import { candidateSchema, sourceIdentity } from "@/lib/video-candidates";
it("first research batch covers all existing categories without source duplicates or known live URLs", () => {
  const rows = manifest.candidates,
    keys = rows.map((c) => sourceIdentity(c.source_url));
  expect(rows.length).toBeGreaterThanOrEqual(150);
  expect(new Set(keys).size).toBe(rows.length);
  expect(new Set(rows.map((c) => c.category_slug))).toEqual(
    new Set(dictionaries.categories.map((c) => c.slug)),
  );
  const live = new Set(inventory.rows.map((v) => sourceIdentity(v.url)));
  expect(keys.some((k) => live.has(k))).toBe(false);
});
it("research metadata cannot silently clear rights, declare TV readiness or import a file", () => {
  for (const row of manifest.candidates) {
    candidateSchema.parse({ ...row, category_id: "f02d0000-0000-4000-8000-000000000001" });
    expect(row.license_status).toBe("request_needed");
    expect(row.import_status).toBe("not_imported");
    expect(row.imported_video_id).toBeNull();
    expect(row.tv_status).toBe("unassessed");
    expect(row.rights_holder_verified).toBe(false);
    expect(row.storage_allowed || row.public_playback_allowed || row.multi_clinic_allowed).toBe(
      false,
    );
  }
});
