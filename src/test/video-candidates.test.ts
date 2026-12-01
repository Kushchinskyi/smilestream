import { it, expect } from "vitest";
import {
  blankCandidate,
  candidateSchema,
  sourceIdentity,
  filterCandidates,
  type VideoCandidate,
} from "@/lib/video-candidates";
const category = "f02d0000-0000-4000-8000-000000000001";
const draft = () => ({
  ...blankCandidate(category),
  title: "Scanning",
  source_name: "Source",
  source_url: "https://www.youtube.com/watch?v=AbCdEfGhI12",
});
it("deduplicates YouTube short/watch/embed and Vimeo player aliases", () => {
  expect(sourceIdentity("https://youtu.be/AbCdEfGhI12?si=tracking")).toBe(
    sourceIdentity("https://www.youtube.com/shorts/AbCdEfGhI12"),
  );
  expect(sourceIdentity("https://www.youtube.com/embed/AbCdEfGhI12")).toBe(
    sourceIdentity(draft().source_url),
  );
  expect(sourceIdentity("https://player.vimeo.com/video/427304064")).toBe(
    sourceIdentity("https://vimeo.com/427304064"),
  );
  expect(sourceIdentity("https://example.com/process/?utm_source=mail#video")).toBe(
    "example.com/process",
  );
});
it("rejects credentials, private addresses and non-HTTPS or playlist-only sources", () => {
  for (const u of [
    "http://example.com/v",
    "javascript:alert(1)",
    "https://user:password@example.com",
    "https://127.0.0.1/v",
    "https://www.youtube.com/playlist?list=abc",
  ])
    expect(() => sourceIdentity(u)).toThrow();
});
it("keeps unknown technical metadata nullable and accepts portrait sources", () => {
  expect(candidateSchema.parse(draft()).duration_seconds).toBeNull();
  expect(
    candidateSchema.parse({
      ...draft(),
      width: 1080,
      height: 1920,
      aspect_ratio: "9:16",
      tv_status: "needs_adaptation",
    }).height,
  ).toBe(1920);
  expect(() => candidateSchema.parse({ ...draft(), width: 1080 })).toThrow();
});
it("blocks unlicensed imports and fake imported flags", () => {
  expect(() => candidateSchema.parse({ ...draft(), import_status: "ready_for_import" })).toThrow();
  expect(() =>
    candidateSchema.parse({
      ...draft(),
      license_status: "cleared",
      license_evidence: "Public on YouTube",
    }),
  ).toThrow();
  const cleared = {
    ...draft(),
    license_status: "cleared",
    rights_holder_verified: true,
    storage_allowed: true,
    public_playback_allowed: true,
    multi_clinic_allowed: true,
    license_evidence: "STAGING permission fixture only, not a real licence",
    tv_status: "ready",
    relevance_status: "matched",
    import_status: "ready_for_import",
  };
  expect(candidateSchema.parse(cleared).imported_video_id).toBeNull();
  expect(() => candidateSchema.parse({ ...cleared, import_status: "imported" })).toThrow();
});
it("filters category, rights, relevance, search and archive independently", () => {
  const row = {
    ...draft(),
    id: category,
    source_identity: sourceIdentity(draft().source_url),
    created_at: "",
    updated_at: "",
  } as VideoCandidate;
  const rows = [row, { ...row, id: "other", is_archived: true }];
  expect(filterCandidates(rows, "scan", category, "unverified", "needs_review", false)).toEqual([
    row,
  ]);
  expect(filterCandidates(rows, "", category, "cleared", "all", false)).toEqual([]);
  expect(filterCandidates(rows, "", "all", "all", "all", true)).toHaveLength(1);
});
