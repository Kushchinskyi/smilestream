import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { VideoCandidateCatalog } from "@/components/VideoCandidateCatalog";
import { blankCandidate, type VideoCandidate } from "@/lib/video-candidates";
const mocks = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn(), categories: vi.fn() }));
vi.mock("@/lib/video-candidates-api", () => ({
  readCandidates: mocks.read,
  saveCandidate: mocks.save,
}));
vi.mock("@/lib/admin-api", () => ({ readPages: mocks.categories }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const id = "f02d0000-0000-4000-8000-000000000001";
function setup() {
  const row = {
    ...blankCandidate(id),
    id,
    title: "Інтраоральне сканування",
    description: "Сканування зубів",
    source_name: "Official source",
    source_url: "https://example.com/process",
    source_identity: "example.com/process",
    created_at: "2026-10-18",
    updated_at: "2026-10-18",
  } as VideoCandidate;
  mocks.read.mockResolvedValue([row]);
  mocks.categories.mockResolvedValue([
    { id, name: "Діагностика", slug: "diagnostics" },
    { id: "f02d0000-0000-4000-8000-000000000002", name: "Гігієна", slug: "hygiene" },
  ]);
  mocks.save.mockImplementation(async (data) => ({ ...row, ...data }));
  return row;
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});
it("loads candidates independently of live playback and filters category", async () => {
  setup();
  render(<VideoCandidateCatalog onDirtyChange={vi.fn()} />);
  expect(await screen.findByRole("heading", { name: "Інтраоральне сканування" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Переглянути джерело ↗" })).toHaveAttribute(
    "href",
    "https://example.com/process",
  );
  fireEvent.change(screen.getByLabelText("Категорія кандидата"), {
    target: { value: "f02d0000-0000-4000-8000-000000000002" },
  });
  expect(
    screen.queryByRole("heading", { name: "Інтраоральне сканування" }),
  ).not.toBeInTheDocument();
  expect(mocks.save).not.toHaveBeenCalled();
});
it("saves edits to the candidate only and keeps unknown dimensions empty", async () => {
  const row = setup();
  render(<VideoCandidateCatalog onDirtyChange={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Редагувати кандидата" }));
  fireEvent.change(screen.getByLabelText("Опис процесу"), {
    target: { value: "Перевірений опис сканування" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Зберегти кандидата" }));
  await waitFor(() =>
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "Перевірений опис сканування",
        width: null,
        height: null,
        license_status: "unverified",
        import_status: "not_imported",
      }),
      row,
    ),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});
it("removes to recoverable archive after confirmation without deleting a video", async () => {
  setup();
  vi.stubGlobal("confirm", vi.fn().mockReturnValue(true));
  render(<VideoCandidateCatalog onDirtyChange={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Видалити зі списку" }));
  await waitFor(() =>
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({ is_archived: true, import_status: "not_imported" }),
      expect.anything(),
    ),
  );
  fireEvent.click(screen.getByLabelText("Архів (видалені зі списку)"));
  expect(await screen.findByRole("heading", { name: "Інтраоральне сканування" })).toBeVisible();
});
