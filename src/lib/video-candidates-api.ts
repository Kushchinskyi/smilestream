import { supabase } from "@/integrations/supabase/client";
import { readPages } from "./admin-api";
import { candidateSchema, type CandidateDraft, type VideoCandidate } from "./video-candidates";
export function readCandidates(signal: AbortSignal) {
  return readPages<VideoCandidate>((a, b) =>
    supabase
      .from("video_candidates")
      .select("*")
      .order("created_at", { ascending: false })
      .order("id")
      .range(a, b)
      .abortSignal(signal),
  );
}
export async function saveCandidate(draft: CandidateDraft, previous?: VideoCandidate) {
  const data = candidateSchema.parse(draft);
  const result = previous
    ? await supabase
        .from("video_candidates")
        .update(data)
        .eq("id", previous.id)
        .eq("updated_at", previous.updated_at)
        .select("*")
        .single()
    : await supabase.from("video_candidates").insert(data).select("*").single();
  if (result.error)
    throw Error(
      result.error.code === "23505"
        ? "Це джерело вже є в каталозі, включно з архівом."
        : result.error.code === "PGRST116"
          ? "Запис уже змінено. Оновіть каталог перед збереженням."
          : "Не збережено: " + result.error.message,
    );
  return result.data;
}
