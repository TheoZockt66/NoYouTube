begin;

alter table public.video_items add column if not exists watched_at timestamptz;

alter table public.video_notes
    add column if not exists video_id text,
    add column if not exists video_title text,
    add column if not exists channel_title text,
    add column if not exists thumbnail_url text;

update public.video_notes n
set video_id = vi.video_id,
    video_title = vi.title,
    channel_title = vi.channel_title,
    thumbnail_url = coalesce(vi.thumbnail_high_url, vi.thumbnail_medium_url, vi.thumbnail_url)
from public.video_items vi
where vi.id = n.video_item_id and vi.user_id = n.user_id and n.video_id is null;

alter table public.video_notes
    alter column video_id set not null,
    alter column video_title set not null,
    alter column video_item_id drop not null;

alter table public.video_notes drop constraint if exists video_notes_video_item_id_fkey;
alter table public.video_notes add constraint video_notes_video_item_id_fkey
    foreign key (video_item_id) references public.video_items(id) on delete set null;
alter table public.video_notes drop constraint if exists video_notes_video_item_id_user_id_key;

create index if not exists idx_video_notes_user_updated on public.video_notes(user_id, updated_at desc);
create index if not exists idx_video_notes_user_video on public.video_notes(user_id, video_id);

drop policy if exists "Users can manage own notes" on public.video_notes;
create policy "Users can manage own notes"
on public.video_notes for all to authenticated
using ((select auth.uid()) = user_id)
with check (
    (select auth.uid()) = user_id
    and (
        video_item_id is null
        or exists (
            select 1 from public.video_items vi
            where vi.id = video_item_id and vi.user_id = (select auth.uid()) and vi.video_id = video_notes.video_id
        )
    )
);

commit;
