-- Research only: candidates never enter read_tv/playback snapshots automatically.
begin;
set local lock_timeout='5s';
create or replace function public.video_source_identity(url text) returns text
language plpgsql immutable strict security invoker set search_path='' as $$
declare host text; path text; identity text; query text;
begin
 if length(url)>2048 or url !~ '^https://[^/@[:space:]]+(/[^[:space:]]*)?$' then raise exception 'Public HTTPS source URL required';end if;
 host=lower(substring(url from '^https://([^/]+)'));
 if host ~ '(^localhost$|^127\.|^10\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2[0-9]|3[01])\.|^\[|:|@)' then raise exception 'Public hostname required';end if;
 path=split_part(regexp_replace(url,'^https://[^/]+',''),'#',1);
 if host in ('youtube.com','www.youtube.com','m.youtube.com','youtube-nocookie.com','www.youtube-nocookie.com','youtu.be','www.youtu.be') then
  identity=case when host in ('youtu.be','www.youtu.be') then substring(path from '^/([A-Za-z0-9_-]{11})([/?]|$)') else coalesce(substring(path from '[?&]v=([A-Za-z0-9_-]{11})(&|$)'),substring(path from '^/(?:shorts|embed|live)/([A-Za-z0-9_-]{11})([/?]|$)')) end;
  if identity is null then raise exception 'Individual YouTube video required';end if;return 'youtube:'||identity;
 elsif host in ('vimeo.com','www.vimeo.com','player.vimeo.com') then
  identity=substring(path from '^/(?:video/)?([0-9]+)(?:[/?]|$)');
  if identity is not null then return 'vimeo:'||identity;end if;
 end if;
 select string_agg(p,'&' order by p) into query from unnest(string_to_array(split_part(path,'?',2),'&')) p where p<>'' and p !~* '^(utm_[^=]*|fbclid|gclid|ref|si|feature)=';
 return host||regexp_replace(split_part(path,'?',1),'/+$','')||case when query is null then '' else '?'||query end;
end $$;
revoke all on function public.video_source_identity(text) from public,anon;
grant execute on function public.video_source_identity(text) to authenticated,service_role;

create table if not exists public.video_candidates (
 id uuid primary key default gen_random_uuid(),
 source_url text not null,
 source_identity text generated always as (public.video_source_identity(source_url)) stored unique,
 title text not null check(length(btrim(title)) between 1 and 300),
 description text not null default '' check(length(description)<=4000),
 category_id uuid not null references public.video_categories(id) on delete restrict,
 source_name text not null check(length(btrim(source_name)) between 1 and 160),
 rights_holder text not null default '' check(length(rights_holder)<=300),
 rights_holder_verified boolean not null default false,
 duration_seconds numeric check(duration_seconds>0 and duration_seconds<=86400),
 width integer check(width between 1 and 32768), height integer check(height between 1 and 32768),
 aspect_ratio text check(aspect_ratio is null or (length(aspect_ratio)<=40 and aspect_ratio ~ '^[0-9.]+:[0-9.]+$')),
 quality_notes text not null default '' check(length(quality_notes)<=2000),
 verification_basis text not null default '' check(length(verification_basis)<=2000),
 relevance_status text not null default 'needs_review' check(relevance_status in ('matched','needs_review','rejected')),
 license_status text not null default 'unverified' check(license_status in ('unverified','request_needed','cleared','denied')),
 license_evidence text not null default '' check(length(license_evidence)<=4000),
 storage_allowed boolean not null default false,
 public_playback_allowed boolean not null default false,
 multi_clinic_allowed boolean not null default false,
 tv_status text not null default 'unassessed' check(tv_status in ('unassessed','needs_adaptation','ready')),
 import_status text not null default 'not_imported' check(import_status in ('not_imported','ready_for_import','imported')),
 imported_video_id uuid references public.videos(id) on delete restrict,
 is_archived boolean not null default false,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 constraint candidate_dimensions_pair check((width is null)=(height is null)),
 constraint candidate_rights_gate check(license_status<>'cleared' or (rights_holder_verified and storage_allowed and public_playback_allowed and multi_clinic_allowed and length(btrim(license_evidence))>=20)),
 constraint candidate_import_gate check(import_status='not_imported' or (license_status='cleared' and tv_status='ready' and relevance_status='matched' and not is_archived)),
 constraint candidate_import_reference check((import_status='imported')=(imported_video_id is not null))
);
create index if not exists video_candidates_category_idx on public.video_candidates(category_id);
create index if not exists video_candidates_imported_video_idx on public.video_candidates(imported_video_id) where imported_video_id is not null;
create index if not exists video_candidates_queue_idx on public.video_candidates(is_archived,relevance_status,license_status,created_at desc);
alter table public.video_candidates enable row level security;
revoke all on public.video_candidates from public,anon,authenticated;
grant select,insert,update,delete on public.video_candidates to authenticated;
grant all on public.video_candidates to service_role;
do $$begin
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='video_candidates' and policyname='candidate_admin') then
  create policy candidate_admin on public.video_candidates for all to authenticated using((select public.has_role((select auth.uid()),'admin'))) with check((select public.has_role((select auth.uid()),'admin')));
 end if;
end $$;
create or replace function public.guard_video_candidate() returns trigger
language plpgsql security invoker set search_path=public as $$
begin
 if exists(select 1 from public.videos v where public.video_source_identity(v.url)=public.video_source_identity(new.source_url) and v.id is distinct from new.imported_video_id) then raise exception 'Source already exists in active video library';end if;
 new.updated_at=clock_timestamp();return new;
end $$;
revoke all on function public.guard_video_candidate() from public,anon;
drop trigger if exists guard_candidate on public.video_candidates;
create trigger guard_candidate before insert or update on public.video_candidates for each row execute function public.guard_video_candidate();
commit;
