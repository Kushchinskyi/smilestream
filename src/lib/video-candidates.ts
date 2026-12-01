import { z } from "zod";
export const RELEVANCE = {
  matched: "Відповідає тематиці",
  needs_review: "Потребує перевірки",
  rejected: "Відхилено",
} as const;
export const LICENSE = {
  unverified: "Права не перевірено",
  request_needed: "Потрібен дозвіл",
  cleared: "Права підтверджено",
  denied: "Дозволу немає",
} as const;
export const TV_PREPARATION = {
  unassessed: "Не перевірено",
  needs_adaptation: "Потрібна адаптація",
  ready: "Технічно готове",
} as const;
export const IMPORT = {
  not_imported: "Не імпортовано",
  ready_for_import: "Дозволено до імпорту",
  imported: "Імпортовано",
} as const;
export function sourceIdentity(raw: string) {
  const url = new URL(raw);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    raw.length > 2048 ||
    /^(localhost$|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2[0-9]|3[01])\.|\[)/i.test(
      url.hostname,
    )
  )
    throw Error("Потрібне публічне HTTPS-посилання");
  const host = url.hostname.toLowerCase();
  if (
    [
      "youtube.com",
      "www.youtube.com",
      "m.youtube.com",
      "youtube-nocookie.com",
      "www.youtube-nocookie.com",
      "youtu.be",
      "www.youtu.be",
    ].includes(host)
  ) {
    const id = host.endsWith("youtu.be")
      ? url.pathname.split("/")[1]
      : url.searchParams.get("v") || url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1];
    if (!id || !/^[\w-]{11}$/.test(id)) throw Error("Вкажіть окреме відео YouTube");
    return "youtube:" + id;
  }
  if (["vimeo.com", "www.vimeo.com", "player.vimeo.com"].includes(host)) {
    const id = url.pathname.match(/^\/(?:video\/)?(\d+)(?:\/|$)/)?.[1];
    if (id) return "vimeo:" + id;
  }
  const query = [...url.searchParams]
    .filter(([key]) => !/^(utm_|fbclid$|gclid$|ref$|si$|feature$)/i.test(key))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .sort()
    .join("&");
  return host + url.pathname.replace(/\/+$/, "") + (query ? "?" + query : "");
}
const text = (max: number) => z.string().max(max);
export const candidateSchema = z
  .object({
    title: text(300).trim().min(1),
    description: text(4000),
    category_id: z.string().uuid(),
    source_url: text(2048).superRefine((s, ctx) => {
      try {
        sourceIdentity(s);
      } catch {
        ctx.addIssue({ code: "custom", message: "Потрібне публічне HTTPS-посилання на джерело" });
      }
    }),
    source_name: text(160).trim().min(1),
    rights_holder: text(300),
    rights_holder_verified: z.boolean(),
    duration_seconds: z.number().positive().max(86400).nullable(),
    width: z.number().int().min(1).max(32768).nullable(),
    height: z.number().int().min(1).max(32768).nullable(),
    aspect_ratio: text(40)
      .regex(/^[\d.]+:[\d.]+$/)
      .nullable(),
    quality_notes: text(2000),
    verification_basis: text(2000),
    relevance_status: z.enum(["matched", "needs_review", "rejected"]),
    license_status: z.enum(["unverified", "request_needed", "cleared", "denied"]),
    license_evidence: text(4000),
    storage_allowed: z.boolean(),
    public_playback_allowed: z.boolean(),
    multi_clinic_allowed: z.boolean(),
    tv_status: z.enum(["unassessed", "needs_adaptation", "ready"]),
    import_status: z.enum(["not_imported", "ready_for_import", "imported"]),
    imported_video_id: z.string().uuid().nullable(),
    is_archived: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    if ((v.width === null) !== (v.height === null))
      issue("Вкажіть обидва розміри або залиште їх невідомими");
    if (
      v.license_status === "cleared" &&
      !(
        v.rights_holder_verified &&
        v.storage_allowed &&
        v.public_playback_allowed &&
        v.multi_clinic_allowed &&
        v.license_evidence.trim().length >= 20
      )
    )
      issue(
        "Потрібні підтверджений правовласник і документовані права на зберігання, публічний показ та інші клініки",
      );
    if (
      v.import_status !== "not_imported" &&
      !(
        v.license_status === "cleared" &&
        v.tv_status === "ready" &&
        v.relevance_status === "matched" &&
        !v.is_archived
      )
    )
      issue("Імпорт потребує дозволу та технічної перевірки");
    if ((v.import_status === "imported") !== (v.imported_video_id !== null))
      issue("Імпорт має посилатися на реальний запис відеотеки");
  });
export type CandidateDraft = z.infer<typeof candidateSchema>;
export type VideoCandidate = CandidateDraft & {
  id: string;
  source_identity: string;
  created_at: string;
  updated_at: string;
};
export function blankCandidate(categoryId: string): CandidateDraft {
  return {
    title: "",
    description: "",
    category_id: categoryId,
    source_url: "",
    source_name: "",
    rights_holder: "",
    rights_holder_verified: false,
    duration_seconds: null,
    width: null,
    height: null,
    aspect_ratio: null,
    quality_notes: "",
    verification_basis: "",
    relevance_status: "needs_review",
    license_status: "unverified",
    license_evidence: "",
    storage_allowed: false,
    public_playback_allowed: false,
    multi_clinic_allowed: false,
    tv_status: "unassessed",
    import_status: "not_imported",
    imported_video_id: null,
    is_archived: false,
  };
}
export function filterCandidates(
  rows: VideoCandidate[],
  q: string,
  category: string,
  license: string,
  status: string,
  archived: boolean,
) {
  const needle = q.toLocaleLowerCase("uk");
  return rows.filter(
    (v) =>
      v.is_archived === archived &&
      (category === "all" || v.category_id === category) &&
      (license === "all" || v.license_status === license) &&
      (status === "all" || v.relevance_status === status) &&
      [v.title, v.description, v.source_name, v.rights_holder]
        .join(" ")
        .toLocaleLowerCase("uk")
        .includes(needle),
  );
}
