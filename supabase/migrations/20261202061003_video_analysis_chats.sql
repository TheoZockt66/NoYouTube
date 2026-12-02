begin;

create table if not exists public.video_chats (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    video_item_id uuid references public.video_items(id) on delete set null,
    video_id text not null,
    video_title text not null,
    video_description text not null default '',
    video_duration text,
    channel_title text,
    title text not null check (length(trim(title)) between 1 and 100),
    input_type text not null default 'video' check (input_type in ('video', 'description')),
    initial_prompt text not null default '' check (length(initial_prompt) <= 4000),
    version integer not null default 0 check (version >= 0),
    legacy_summary_id uuid unique references public.video_summaries(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (id, user_id)
);

create table if not exists public.video_chat_messages (
    id uuid primary key default gen_random_uuid(),
    chat_id uuid not null,
    user_id uuid not null references auth.users(id) on delete cascade,
    request_id uuid not null,
    sequence integer not null check (sequence >= 0),
    role text not null check ((role = 'user' and sequence % 2 = 0) or (role = 'assistant' and sequence % 2 = 1)),
    content text not null check (length(trim(content)) > 0 and (role = 'assistant' or length(content) <= 4000)),
    sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array' and jsonb_array_length(sources) <= 30),
    provider_parts jsonb check (provider_parts is null or jsonb_typeof(provider_parts) = 'array'),
    model_version text,
    created_at timestamptz not null default now(),
    foreign key (chat_id, user_id) references public.video_chats(id, user_id) on delete cascade,
    unique (chat_id, sequence),
    unique (chat_id, request_id, role)
);

alter table public.video_chats enable row level security;
alter table public.video_chat_messages enable row level security;

drop policy if exists "Users manage their video chats" on public.video_chats;
create policy "Users manage their video chats" on public.video_chats for all to authenticated
using ((select auth.uid()) = user_id)
with check (
    (select auth.uid()) = user_id
    and (video_item_id is null or exists (
        select 1 from public.video_items vi where vi.id = video_item_id
        and vi.user_id = (select auth.uid()) and vi.video_id = video_chats.video_id
    ))
);

drop policy if exists "Users manage their chat messages" on public.video_chat_messages;
create policy "Users manage their chat messages" on public.video_chat_messages for all to authenticated
using ((select auth.uid()) = user_id)
with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.video_chats c where c.id = chat_id and c.user_id = (select auth.uid()))
);

create index if not exists idx_video_chats_user_video_updated on public.video_chats(user_id, video_id, updated_at desc, id);

create or replace function public.append_video_chat_turn(
    p_chat_id uuid, p_request_id uuid, p_expected_version integer,
    p_user_content text, p_assistant_content text, p_sources jsonb,
    p_provider_parts jsonb, p_model_version text
) returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
    v_chat public.video_chats%rowtype;
    v_previous text;
begin
    select * into v_chat from public.video_chats
    where id = p_chat_id and user_id = (select auth.uid()) for update;
    if not found then raise exception 'Chat not found' using errcode = '42501'; end if;

    select content into v_previous from public.video_chat_messages
    where chat_id = p_chat_id and user_id = (select auth.uid()) and request_id = p_request_id and role = 'user';
    if found then
        if v_previous is distinct from p_user_content then
            raise exception 'Request already used' using errcode = '22023';
        end if;
        if exists (select 1 from public.video_chat_messages where chat_id = p_chat_id and request_id = p_request_id and role = 'assistant') then
            return v_chat.version;
        end if;
    end if;
    if v_chat.version is distinct from p_expected_version then
        raise exception 'Chat changed' using errcode = '40001';
    end if;
    if p_request_id is null or p_user_content is null or p_assistant_content is null then
        raise exception 'Missing message' using errcode = '22023';
    end if;

    insert into public.video_chat_messages(chat_id, user_id, request_id, sequence, role, content)
    values (p_chat_id, v_chat.user_id, p_request_id, v_chat.version * 2, 'user', p_user_content);
    insert into public.video_chat_messages(chat_id, user_id, request_id, sequence, role, content, sources, provider_parts, model_version)
    values (p_chat_id, v_chat.user_id, p_request_id, v_chat.version * 2 + 1, 'assistant', p_assistant_content,
        coalesce(p_sources, '[]'::jsonb), p_provider_parts, p_model_version);
    update public.video_chats set version = version + 1, updated_at = now(),
        title = case when version = 0 then left(regexp_replace(p_user_content, '\s+', ' ', 'g'), 80) else title end,
        initial_prompt = case when version = 0 then p_user_content else initial_prompt end
    where id = p_chat_id
    returning version into v_chat.version;
    return v_chat.version;
end;
$$;

revoke all on function public.append_video_chat_turn(uuid, uuid, integer, text, text, jsonb, jsonb, text) from public, anon;
grant execute on function public.append_video_chat_turn(uuid, uuid, integer, text, text, jsonb, jsonb, text) to authenticated;
grant select, insert, update, delete on public.video_chats, public.video_chat_messages to authenticated;
grant all on public.video_chats, public.video_chat_messages to service_role;

-- Retain existing analyses as separate chats without modifying the original summaries.
do $$
declare
    v_summary record;
    v_chat_id uuid;
    v_request_id uuid;
    v_content text;
    v_section record;
    v_lines text;
begin
    for v_summary in
        select s.*, vi.id as item_id, coalesce(vi.title, 'Gespeicherte Analyse') as video_title,
            vi.description, vi.channel_title, vi.duration
        from public.video_summaries s
        left join lateral (
            select v.* from public.video_items v where v.video_id = s.video_id and v.user_id = s.user_id
            order by v.created_at desc, v.id limit 1
        ) vi on true
        where length(trim(coalesce(s.tldr, ''))) > 0
        and not exists (select 1 from public.video_chats c where c.legacy_summary_id = s.id)
    loop
        insert into public.video_chats(user_id, video_item_id, video_id, video_title, video_description, video_duration,
            channel_title, title, input_type, initial_prompt, version, legacy_summary_id, created_at, updated_at)
        values (v_summary.user_id, v_summary.item_id, v_summary.video_id, v_summary.video_title, coalesce(v_summary.description, ''),
            v_summary.duration, v_summary.channel_title, 'Bisherige Analyse', 'description',
            'Fasse das Video anhand von Titel und Beschreibung zusammen.', 1, v_summary.id, v_summary.created_at, v_summary.updated_at)
        on conflict (legacy_summary_id) do nothing returning id into v_chat_id;
        if v_chat_id is null then continue; end if;
        v_content := v_summary.tldr;
        for v_section in select * from (values
            ('Themen', v_summary.bullets -> 'topics'),
            ('Fakten und Aussagen', case when jsonb_typeof(v_summary.bullets) = 'array' then v_summary.bullets else v_summary.bullets -> 'facts' end),
            ('Erwähnte Referenzen', v_summary.bullets -> 'sources_mentioned')
        ) sections(title, items)
        loop
            if jsonb_typeof(v_section.items) = 'array' then
                select string_agg(ordinality::text || '. ' || value, E'\n' order by ordinality) into v_lines
                from jsonb_array_elements_text(v_section.items) with ordinality;
                if v_lines is not null then v_content := v_content || E'\n\n' || v_section.title || E'\n' || v_lines; end if;
            end if;
        end loop;
        if length(trim(coalesce(v_summary.why_relevant, ''))) > 0 then
            v_content := v_content || E'\n\nEinordnung\n' || v_summary.why_relevant;
        end if;
        v_request_id := gen_random_uuid();
        insert into public.video_chat_messages(chat_id, user_id, request_id, sequence, role, content, created_at)
        values (v_chat_id, v_summary.user_id, v_request_id, 0, 'user', 'Fasse das Video anhand von Titel und Beschreibung zusammen.', v_summary.created_at);
        insert into public.video_chat_messages(chat_id, user_id, request_id, sequence, role, content, sources, model_version, created_at)
        values (v_chat_id, v_summary.user_id, v_request_id, 1, 'assistant', v_content,
            jsonb_build_array(jsonb_build_object('title', v_summary.video_title, 'url', 'https://www.youtube.com/watch?v=' || v_summary.video_id,
                'kind', 'description')), v_summary.model_version, v_summary.created_at);
    end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
