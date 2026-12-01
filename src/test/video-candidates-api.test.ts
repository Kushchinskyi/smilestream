import { afterEach, it, expect, vi } from "vitest";
import { blankCandidate, type VideoCandidate } from "@/lib/video-candidates";
const mocks = vi.hoisted(() => ({ from: vi.fn(), eq: vi.fn(), single: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
import { saveCandidate } from "@/lib/video-candidates-api";
const id = "f02d0000-0000-4000-8000-000000000001";
const draft = () => ({
  ...blankCandidate(id),
  title: "Процес",
  source_name: "Автор",
  source_url: "https://example.com/process",
});
afterEach(() => vi.clearAllMocks());
function query() {
  const chain = {
    update: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    eq: mocks.eq,
    select: vi.fn().mockReturnThis(),
    single: mocks.single,
  };
  mocks.eq.mockReturnValue(chain);
  mocks.from.mockReturnValue(chain);
  return chain;
}
it("rejects an unlicensed import before making a backend request", async () => {
  await expect(saveCandidate({ ...draft(), import_status: "ready_for_import" })).rejects.toThrow();
  expect(mocks.from).not.toHaveBeenCalled();
});
it("protects concurrent edits with the previous revision instead of overwriting", async () => {
  query();
  mocks.single.mockResolvedValue({ data: null, error: { code: "PGRST116" } });
  const previous = {
    ...draft(),
    id,
    source_identity: "example.com/process",
    created_at: "2026-10-18",
    updated_at: "2026-10-18T18:00:00.123456Z",
  } as VideoCandidate;
  await expect(saveCandidate({ ...draft(), description: "My draft" }, previous)).rejects.toThrow(
    "Запис уже змінено",
  );
  expect(mocks.eq).toHaveBeenCalledWith("updated_at", previous.updated_at);
});
it("reports a duplicate without upserting over an existing candidate", async () => {
  const chain = query();
  mocks.single.mockResolvedValue({ data: null, error: { code: "23505" } });
  await expect(saveCandidate(draft())).rejects.toThrow("включно з архівом");
  expect(chain.update).not.toHaveBeenCalled();
  expect(chain.insert).toHaveBeenCalledOnce();
});
