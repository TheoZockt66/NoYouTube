-- Run on the existing NoYoutube database after reviewing the changes.
-- Existing notes and videos are retained.
begin;

-- 20261123042431_reactivate_feed_and_notifications.sql
alter table public.categories add column if not exists exclude_shorts boolean not null default true;
alter table public.sources add column if not exists exclude_shorts boolean default null;

alter view public.deduplicated_feed set (security_invoker = true);

drop policy if exists "Users can manage own source_categories" on public.source_categories;
create policy "Users can manage own source_categories"
on public.source_categories for all to authenticated
using (
    exists (select 1 from public.sources s where s.id = source_id and s.user_id = (select auth.uid()))
    and exists (select 1 from public.categories c where c.id = category_id and c.user_id = (select auth.uid()))
)
with check (
    exists (select 1 from public.sources s where s.id = source_id and s.user_id = (select auth.uid()))
    and exists (select 1 from public.categories c where c.id = category_id and c.user_id = (select auth.uid()))
);

drop policy if exists "Users can manage own video items" on public.video_items;
create policy "Users can manage own video items"
on public.video_items for all to authenticated
using ((select auth.uid()) = user_id)
with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.sources s where s.id = source_id and s.user_id = (select auth.uid()))
);

drop policy if exists "Users can manage own notes" on public.video_notes;
create policy "Users can manage own notes"
on public.video_notes for all to authenticated
using ((select auth.uid()) = user_id)
with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.video_items vi where vi.id = video_item_id and vi.user_id = (select auth.uid()))
);

create table if not exists public.push_subscriptions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    endpoint text not null unique check (
        endpoint ~ '^https://(fcm[.]googleapis[.]com|([a-zA-Z0-9_-]+[.])?push[.]services[.]mozilla[.]com|web[.]push[.]apple[.]com|[a-zA-Z0-9.-]+[.]notify[.]windows[.]com)/'
    ),
    p256dh text not null check (p256dh ~ '^[a-zA-Z0-9_-]{87}=?$'),
    auth text not null check (auth ~ '^[a-zA-Z0-9_-]{22}={0,2}$'),
    category_ids uuid[] not null check (cardinality(category_ids) between 1 and 100),
    last_notified_at timestamptz not null default now(),
    created_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;
drop policy if exists "Users can manage own push subscriptions" on public.push_subscriptions;
create policy "Users can manage own push subscriptions"
on public.push_subscriptions for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create index if not exists idx_push_subscriptions_user on public.push_subscriptions(user_id);
create index if not exists idx_video_items_user_created on public.video_items(user_id, created_at);

create or replace function public.save_source_settings(
    p_source_id uuid,
    p_title text,
    p_title_filter text,
    p_exclude_shorts boolean,
    p_category_ids uuid[]
) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
    if (select auth.uid()) is null or p_title is null or length(trim(p_title)) = 0 then
        raise exception 'Not authorized or missing title';
    end if;
    if p_category_ids is null or cardinality(p_category_ids) <> (
        select count(*) from public.categories c where c.id = any(p_category_ids) and c.user_id = (select auth.uid())
    ) then
        raise exception 'Invalid categories';
    end if;

    update public.sources
    set title = trim(p_title), title_filter = nullif(trim(p_title_filter), ''),
        exclude_shorts = p_exclude_shorts, updated_at = now()
    where id = p_source_id and user_id = (select auth.uid());
    if not found then
        raise exception 'Source not found';
    end if;

    delete from public.source_categories where source_id = p_source_id;
    insert into public.source_categories(source_id, category_id)
    select p_source_id, unnest(p_category_ids);
end;
$$;

revoke all on function public.save_source_settings(uuid, text, text, boolean, uuid[]) from public, anon;
grant execute on function public.save_source_settings(uuid, text, text, boolean, uuid[]) to authenticated;
grant usage on schema public to authenticated;
grant select, insert, update, delete on
    public.categories, public.sources, public.source_categories, public.video_items,
    public.video_notes, public.video_summaries, public.sync_logs, public.push_subscriptions
to authenticated;
grant select on public.deduplicated_feed to authenticated;
grant all on public.categories, public.sources, public.source_categories, public.video_items,
    public.video_notes, public.video_summaries, public.sync_logs, public.push_subscriptions to service_role;

with states as (
    select user_id, video_id, bool_or(watched) as watched, bool_or(bookmarked) as bookmarked, bool_or(hidden) as hidden
    from public.video_items group by user_id, video_id
)
update public.video_items vi
set watched = states.watched, bookmarked = states.bookmarked, hidden = states.hidden
from states where vi.user_id = states.user_id and vi.video_id = states.video_id
and (vi.watched, vi.bookmarked, vi.hidden) is distinct from (states.watched, states.bookmarked, states.hidden);

-- 20261129160331_watch_timestamps_and_video_notes.sql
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

-- 20261201055202_subscription_import_limit.sql
alter table public.sources
    add column if not exists import_limit integer
    constraint sources_import_limit_check check (import_limit in (15, 50, 100, 250, 500, 1000));

create or replace function public.save_source_settings_with_import(
    p_source_id uuid,
    p_title text,
    p_title_filter text,
    p_exclude_shorts boolean,
    p_category_ids uuid[],
    p_import_limit integer
) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
    if p_import_limit is not null and p_import_limit not in (15, 50, 100, 250, 500, 1000) then
        raise exception 'Invalid import limit';
    end if;

    perform public.save_source_settings(p_source_id, p_title, p_title_filter, p_exclude_shorts, p_category_ids);

    update public.sources
    set import_limit = p_import_limit, updated_at = now()
    where id = p_source_id and user_id = (select auth.uid());
    if not found then
        raise exception 'Source not found';
    end if;
end;
$$;

revoke all on function public.save_source_settings_with_import(uuid, text, text, boolean, uuid[], integer) from public, anon;
grant execute on function public.save_source_settings_with_import(uuid, text, text, boolean, uuid[], integer) to authenticated;

notify pgrst, 'reload schema';

commit;
