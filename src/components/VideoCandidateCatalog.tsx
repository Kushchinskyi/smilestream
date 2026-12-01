import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { readPages } from "@/lib/admin-api";
import { readCandidates, saveCandidate } from "@/lib/video-candidates-api";
import {
  blankCandidate,
  filterCandidates,
  candidateSchema,
  RELEVANCE,
  LICENSE,
  TV_PREPARATION,
  IMPORT,
  type CandidateDraft,
  type VideoCandidate,
} from "@/lib/video-candidates";
import type { VideoCategory } from "@/lib/video-taxonomy";
import { useUnsaved } from "@/hooks/use-unsaved";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "./ui/dialog";

export function VideoCandidateCatalog({
  onDirtyChange,
}: {
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [rows, setRows] = useState<VideoCandidate[]>([]),
    [categories, setCategories] = useState<VideoCategory[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState("all"),
    [license, setLicense] = useState("all"),
    [status, setStatus] = useState("all"),
    [archived, setArchived] = useState(false),
    [page, setPage] = useState(0);
  const [editing, setEditing] = useState<{
      draft: CandidateDraft;
      previous?: VideoCandidate;
    } | null>(null),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState("");
  const request = useRef<AbortController | null>(null);
  useUnsaved(editing !== null);
  useEffect(() => {
    onDirtyChange(editing !== null);
    return () => onDirtyChange(false);
  }, [editing, onDirtyChange]);
  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const timeout = setTimeout(() => controller.abort(), 12000);
    setLoading(true);
    try {
      const [c, v] = await Promise.all([
        readPages<VideoCategory>((a, b) =>
          supabase
            .from("video_categories")
            .select("*")
            .order("sort_order")
            .order("id")
            .range(a, b)
            .abortSignal(controller.signal),
        ),
        readCandidates(controller.signal),
      ]);
      if (!controller.signal.aborted) {
        setCategories(c);
        setRows(v);
        setError("");
      }
    } catch {
      if (request.current === controller)
        setError(
          "Каталог недоступний. Перевірте мережу, права адміністратора та міграцію video_candidates_catalog.",
        );
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [load]);
  useEffect(() => setPage(0), [query, category, license, status, archived]);
  const filtered = filterCandidates(rows, query, category, license, status, archived);
  function close() {
    if (!busy && confirm("Закрити редактор кандидата? Незбережені зміни буде втрачено."))
      setEditing(null);
  }
  function change<K extends keyof CandidateDraft>(key: K, value: CandidateDraft[K]) {
    if (editing) setEditing({ ...editing, draft: { ...editing.draft, [key]: value } });
  }
  async function save(draft: CandidateDraft, previous?: VideoCandidate) {
    setBusy(true);
    setFailure("");
    try {
      const row = await saveCandidate(draft, previous);
      setRows((old) => (previous ? old.map((v) => (v.id === row.id ? row : v)) : [row, ...old]));
      setEditing(null);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "Не вдалося зберегти");
    } finally {
      setBusy(false);
    }
  }
  const d = editing?.draft;
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">ПОШУК І ВІДБІР КОНТЕНТУ</p>
          <h1>
            Відеокандидати{" "}
            <span className="count-badge">{rows.filter((v) => !v.is_archived).length}</span>
          </h1>
          <p>Окремий робочий каталог. Кандидати не потрапляють до ефіру автоматично.</p>
        </div>
        <button
          className="button primary"
          disabled={!categories.length}
          onClick={() => {
            setFailure("");
            setEditing({ draft: blankCandidate(categories[0]!.id) });
          }}
        >
          Додати кандидата
        </button>
      </div>
      <section className="panel">
        <p>
          Зберігаємо посилання та перевірені відомості. Перегляд відкриває першоджерело; захищені
          файли не копіюються. Відсутні розміри та тривалість означають «невідомо».
        </p>
        <p className="subtle-note">
          Підключення R2 для імпорту не підтверджене. Позначка «Дозволено до імпорту» — лише
          підготовка; вона не завантажує MP4 і не змінює 25 чинних відео.
        </p>
      </section>
      {error && (
        <p role="alert" className="error-banner">
          {error}
        </p>
      )}
      {failure && !editing && (
        <p role="alert" className="error-banner">
          {failure}
        </p>
      )}
      <section className="panel">
        <div className="taxonomy-filters">
          <label>
            Пошук кандидатів
            <input value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <label>
            Категорія кандидата
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="all">Усі категорії</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({rows.filter((v) => v.category_id === c.id && !v.is_archived).length})
                </option>
              ))}
            </select>
          </label>
          <label>
            Права
            <select value={license} onChange={(e) => setLicense(e.target.value)}>
              <option value="all">Усі статуси</option>
              {Object.entries(LICENSE).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Відповідність
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">Усі статуси</option>
              {Object.entries(RELEVANCE).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={archived}
              onChange={(e) => setArchived(e.target.checked)}
            />
            Архів (видалені зі списку)
          </label>
          <button className="button" disabled={loading} onClick={() => void load()}>
            Оновити кандидатів
          </button>
        </div>
        <p role="status">
          {loading
            ? "Завантаження…"
            : `Знайдено ${filtered.length} · підтверджені права: ${rows.filter((v) => v.license_status === "cleared").length} · імпортовано: ${rows.filter((v) => v.import_status === "imported").length}`}
        </p>
        <div className="candidate-list">
          {filtered.slice(page * 20, (page + 1) * 20).map((v) => (
            <article className="candidate-card" key={v.id}>
              <div>
                <small>
                  {categories.find((c) => c.id === v.category_id)?.name} · {v.source_name}
                </small>
                <h2>{v.title}</h2>
                <p>{v.description}</p>
                <p className="subtle-note">
                  Правовласник{" "}
                  {v.rights_holder_verified
                    ? "(підтверджений)"
                    : "(заявлений джерелом; потребує перевірки)"}
                  : {v.rights_holder || "невідомо"}
                </p>
                <p>
                  {v.duration_seconds === null ? "Тривалість невідома" : `${v.duration_seconds} с`}{" "}
                  · {v.width ? `${v.width}×${v.height}` : "Роздільність невідома"} ·{" "}
                  {v.aspect_ratio || "Пропорції невідомі"}
                </p>
                <div className="candidate-badges">
                  <span className="pill">{RELEVANCE[v.relevance_status]}</span>
                  <span className="pill">{LICENSE[v.license_status]}</span>
                  <span className="pill">{TV_PREPARATION[v.tv_status]}</span>
                  <span className="pill">{IMPORT[v.import_status]}</span>
                </div>
                <details>
                  <summary>Підстава та якість джерела</summary>
                  <p>{v.verification_basis || "Потребує перевірки змісту"}</p>
                  <p>{v.quality_notes || "Технічний аналіз файлу не виконано"}</p>
                </details>
              </div>
              <div className="candidate-actions">
                <a className="button" href={v.source_url} target="_blank" rel="noopener noreferrer">
                  Переглянути джерело ↗
                </a>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => {
                    setFailure("");
                    setEditing({ draft: candidateSchema.parse(v), previous: v });
                  }}
                >
                  Редагувати кандидата
                </button>
                <button
                  className="button"
                  disabled={busy || v.import_status !== "not_imported"}
                  onClick={() => {
                    if (
                      confirm(
                        archived
                          ? "Повернути кандидата до робочого списку?"
                          : "Прибрати кандидата до архіву? Його можна буде відновити. Файли та відеотека не зміняться.",
                      )
                    )
                      void save({ ...candidateSchema.parse(v), is_archived: !archived }, v);
                  }}
                >
                  {archived ? "Відновити" : "Видалити зі списку"}
                </button>
              </div>
            </article>
          ))}
        </div>
        {!loading && !filtered.length && <p>Немає кандидатів за цими фільтрами.</p>}
        <div className="list-footer">
          <button className="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
            Попередні кандидати
          </button>
          <span>Сторінка {page + 1}</span>
          <button
            className="button"
            disabled={(page + 1) * 20 >= filtered.length}
            onClick={() => setPage(page + 1)}
          >
            Наступні кандидати
          </button>
        </div>
      </section>
      {editing && d && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) close();
          }}
        >
          <DialogContent className="admin-dialog taxonomy-dialog">
            <DialogTitle>Редактор відеокандидата</DialogTitle>
            <DialogDescription>
              Зміни стосуються лише каталогу пошуку. Відео та теги чинної бібліотеки не змінюються.
            </DialogDescription>
            <form
              className="editor-form"
              onSubmit={(e) => {
                e.preventDefault();
                void save(d, editing.previous);
              }}
            >
              {(
                [
                  ["title", "Назва", 300],
                  ["description", "Опис процесу", 4000],
                  ["source_url", "URL першоджерела", 2048],
                  ["source_name", "Джерело / автор", 160],
                  ["rights_holder", "Заявлений правовласник", 300],
                  ["verification_basis", "Підстава перевірки змісту", 2000],
                  ["quality_notes", "Якість та адаптація", 2000],
                  ["license_evidence", "Документи й обсяг дозволу", 4000],
                ] as const
              ).map(([key, label, max]) => (
                <label key={key}>
                  {label}
                  {[
                    "description",
                    "verification_basis",
                    "quality_notes",
                    "license_evidence",
                  ].includes(key) ? (
                    <textarea
                      maxLength={max}
                      value={d[key]}
                      onChange={(e) => change(key, e.target.value)}
                    />
                  ) : (
                    <input
                      maxLength={max}
                      required={["title", "source_url", "source_name"].includes(key)}
                      value={d[key]}
                      onChange={(e) => change(key, e.target.value)}
                    />
                  )}
                </label>
              ))}
              <label>
                Основна категорія
                <select
                  value={d.category_id}
                  onChange={(e) => change("category_id", e.target.value)}
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              {(
                [
                  ["duration_seconds", "Тривалість, с"],
                  ["width", "Ширина"],
                  ["height", "Висота"],
                ] as const
              ).map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    type="number"
                    min="0.001"
                    step={key === "duration_seconds" ? "any" : "1"}
                    value={d[key] ?? ""}
                    onChange={(e) =>
                      change(key, e.target.value === "" ? null : Number(e.target.value))
                    }
                  />
                </label>
              ))}
              <label>
                Пропорції (наприклад 9:16)
                <input
                  value={d.aspect_ratio ?? ""}
                  onChange={(e) => change("aspect_ratio", e.target.value || null)}
                />
              </label>
              {(
                [
                  ["relevance_status", "Відповідність тематиці", RELEVANCE],
                  ["license_status", "Ліцензійний статус", LICENSE],
                  ["tv_status", "Підготовка TV", TV_PREPARATION],
                  ["import_status", "Статус імпорту", IMPORT],
                ] as const
              ).map(([key, label, values]) => (
                <label key={key}>
                  {label}
                  <select
                    disabled={d.import_status === "imported" && key === "import_status"}
                    value={d[key]}
                    onChange={(e) => change(key, e.target.value as never)}
                  >
                    {Object.entries(values).map(([k, v]) => (
                      <option
                        key={k}
                        value={k}
                        disabled={
                          key === "import_status" &&
                          k === "imported" &&
                          d.import_status !== "imported"
                        }
                      >
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              {(
                [
                  ["rights_holder_verified", "Правовласника перевірено"],
                  ["storage_allowed", "Дозволено зберігання файлу"],
                  ["public_playback_allowed", "Дозволено публічний показ у клініці"],
                  ["multi_clinic_allowed", "Дозволено використання іншими клініками Smile Stream"],
                ] as const
              ).map(([key, label]) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={d[key]}
                    onChange={(e) => change(key, e.target.checked)}
                  />
                  {label}
                </label>
              ))}
              <p className="subtle-note">
                Покупка доступу до курсу або наявність кнопки Download не підтверджує ці права.
                Вкажіть документ і необхідні дозволи. Невідомі параметри залишайте порожніми.
              </p>
              {failure && (
                <p role="alert" className="error-banner">
                  {failure}
                </p>
              )}
              <div className="dialog-actions">
                <button type="button" className="button" disabled={busy} onClick={close}>
                  Скасувати
                </button>
                <button className="button primary" disabled={busy}>
                  Зберегти кандидата
                </button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
