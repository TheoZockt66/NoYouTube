begin;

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
