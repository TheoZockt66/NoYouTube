import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('database upgrade preserves saved state and enforces ownership for feeds, assignments and notes', async () => {
    const db = new PGlite()
    try {
        await db.exec(`
            create role authenticated;
            create role anon;
            create role service_role bypassrls;
            create schema auth;
            create table auth.users(id uuid primary key);
            create function auth.uid() returns uuid language sql stable as $$
                select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
            $$;
            grant usage on schema auth to authenticated, anon;
            insert into auth.users values ('10000000-0000-4000-8000-000000000001'), ('10000000-0000-4000-8000-000000000002');
        `)
        const schema = await fs.readFile(new URL('../supabase-schema.sql', import.meta.url), 'utf8')
        await db.exec(schema.replace('create extension if not exists "uuid-ossp";', '').replaceAll('uuid_generate_v4()', 'gen_random_uuid()'))
        await db.exec(`
            insert into public.categories(id, user_id, name) values
                ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Tech'),
                ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Private');
            insert into public.sources(id, user_id, type, external_id, title) values
                ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'channel', 'channel-a', 'Channel A'),
                ('30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'playlist', 'playlist-a', 'Playlist A'),
                ('30000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', 'channel', 'channel-b', 'Channel B');
            insert into public.video_items(id, user_id, source_id, video_id, title, published_at, bookmarked) values
                ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 'same', 'Video', now(), false),
                ('40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002', 'same', 'Video', now(), true),
                ('40000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000003', 'other', 'Private', now(), false);
        `)
        const migration = await fs.readFile(new URL('../supabase/migrations/20261123042431_reactivate_feed_and_notifications.sql', import.meta.url), 'utf8')
        await db.exec(migration)
        const defaults = await db.query<{ exclude_shorts: boolean }>('select exclude_shorts from public.categories')
        assert.ok(defaults.rows.every(row => row.exclude_shorts))
        const saved = await db.query<{ bookmarked: boolean }>("select bookmarked from public.video_items where video_id = 'same'")
        assert.ok(saved.rows.every(row => row.bookmarked))

        await db.exec(`set role authenticated;
            select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);`)
        const feed = await db.query<{ user_id: string }>('select user_id from public.deduplicated_feed')
        assert.equal(feed.rows.length, 1)
        assert.equal(feed.rows[0].user_id, '10000000-0000-4000-8000-000000000001')
        await assert.rejects(db.exec(`insert into public.source_categories(source_id, category_id) values (
            '30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002');`))
        await assert.rejects(db.exec(`insert into public.video_notes(user_id, video_item_id, note) values (
            '10000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000003', 'Invalid');`))
        await db.exec(`select public.save_source_settings('30000000-0000-4000-8000-000000000001', 'Updated', '20:00 Uhr\n18:00 Uhr', false,
            array['20000000-0000-4000-8000-000000000001']::uuid[]);`)
        await assert.rejects(db.exec(`select public.save_source_settings('30000000-0000-4000-8000-000000000001', 'Wrong', null, true,
            array['20000000-0000-4000-8000-000000000002']::uuid[]);`))
        const source = await db.query<{ title: string, title_filter: string, exclude_shorts: boolean }>("select title, title_filter, exclude_shorts from public.sources where external_id = 'channel-a'")
        assert.equal(source.rows[0].title, 'Updated')
        assert.equal(source.rows[0].title_filter, '20:00 Uhr\n18:00 Uhr')
        assert.equal(source.rows[0].exclude_shorts, false)
        const links = await db.query('select * from public.source_categories')
        assert.equal(links.rows.length, 1)
        await assert.rejects(db.exec(`insert into public.push_subscriptions(user_id, endpoint, p256dh, auth, category_ids) values (
            '10000000-0000-4000-8000-000000000001', 'https://127.0.0.1/private', repeat('A', 87), repeat('A', 22),
            array['20000000-0000-4000-8000-000000000001']::uuid[]);`))

        await db.exec(`insert into public.video_notes(user_id, video_item_id, note) values
            ('10000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'First existing note'),
            ('10000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', 'Second existing note');
            reset role;`)
        const notesUpgrade = await fs.readFile(new URL('../supabase/migrations/20261129160331_watch_timestamps_and_video_notes.sql', import.meta.url), 'utf8')
        await db.exec(notesUpgrade)
        await db.exec(`set role authenticated;
            select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);`)
        const oldNotes = await db.query<{ video_id: string, note: string }>('select video_id, note from public.video_notes order by note')
        assert.equal(oldNotes.rows.length, 2)
        assert.ok(oldNotes.rows.every(note => note.video_id === 'same'))
        assert.equal(oldNotes.rows[0].note, 'First existing note')
        await db.exec(`insert into public.video_notes(user_id, video_item_id, video_id, video_title, note) values
            ('10000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', 'same', 'Video', 'Third note');`)
        await assert.rejects(db.exec(`insert into public.video_notes(user_id, video_item_id, video_id, video_title, note) values
            ('10000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000003', 'other', 'Private', 'Invalid');`),
        (error: unknown) => (error as { code: string }).code === '42501')
        await db.exec(`update public.video_items set watched = true, watched_at = '2026-11-29T12:00:00Z'
            where video_id = 'same';`)
        const watched = await db.query<{ watched_at: Date | string }>("select watched_at from public.video_items where video_id = 'same'")
        assert.equal(watched.rows.length, 2)
        assert.ok(watched.rows.every(video => new Date(video.watched_at).toISOString() === '2026-11-29T12:00:00.000Z'))
        await db.exec('reset role')
        const importUpgrade = await fs.readFile(new URL('../supabase/migrations/20261201055202_subscription_import_limit.sql', import.meta.url), 'utf8')
        await db.exec(importUpgrade)
        const initialLimits = await db.query<{ import_limit: number | null }>('select import_limit from public.sources')
        assert.ok(initialLimits.rows.every(row => row.import_limit === null))
        await db.exec(`set role authenticated;
            select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);`)
        await db.exec(`select public.save_source_settings_with_import('30000000-0000-4000-8000-000000000001', 'Import 100', '20:00 Uhr\n18:00 Uhr', false,
            array['20000000-0000-4000-8000-000000000001']::uuid[], 100);`)
        await assert.rejects(db.exec(`select public.save_source_settings_with_import('30000000-0000-4000-8000-000000000001', 'Invalid limit', null, true,
            array[]::uuid[], 37);`), /Invalid import limit/)
        await assert.rejects(db.exec(`select public.save_source_settings_with_import('30000000-0000-4000-8000-000000000001', 'Foreign category', null, true,
            array['20000000-0000-4000-8000-000000000002']::uuid[], 500);`))
        await assert.rejects(db.exec(`select public.save_source_settings_with_import('30000000-0000-4000-8000-000000000003', 'Foreign source', null, false,
            array[]::uuid[], 500);`), /Source not found/)
        const foreignUpdate = await db.query("update public.sources set import_limit = 500 where external_id = 'channel-b' returning id")
        assert.equal(foreignUpdate.rows.length, 0)
        await db.exec(`select public.save_source_settings_with_import('30000000-0000-4000-8000-000000000002', 'Limited playlist', null, false,
            array[]::uuid[], 50);`)
        await db.exec(`select public.save_source_settings_with_import('30000000-0000-4000-8000-000000000002', 'Full playlist', null, false,
            array[]::uuid[], null);`)
        await db.exec('reset role')
        await db.exec(importUpgrade)
        const retainedLimit = await db.query<{ title: string, title_filter: string, import_limit: number }>(
            "select title, title_filter, import_limit from public.sources where external_id = 'channel-a'")
        assert.deepEqual(retainedLimit.rows, [{ title: 'Import 100', title_filter: '20:00 Uhr\n18:00 Uhr', import_limit: 100 }])
        const playlistLimit = await db.query<{ import_limit: null }>("select import_limit from public.sources where external_id = 'playlist-a'")
        assert.equal(playlistLimit.rows[0].import_limit, null)
        const permissions = await db.query<{ security_definer: boolean, anon_execute: boolean }>(`select p.prosecdef as security_definer,
            has_function_privilege('anon', p.oid, 'execute') as anon_execute from pg_proc p
            where p.proname = 'save_source_settings_with_import'`)
        assert.deepEqual(permissions.rows, [{ security_definer: false, anon_execute: false }])
        await db.exec(`set role authenticated;
            select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);`)
        await db.exec(`delete from public.sources where id = '30000000-0000-4000-8000-000000000001';`)
        const retained = await db.query<{ video_item_id: string | null, video_id: string, video_title: string, note: string }>(
            "select video_item_id, video_id, video_title, note from public.video_notes where note = 'First existing note'")
        assert.equal(retained.rows[0].video_item_id, null)
        assert.equal(retained.rows[0].video_id, 'same')
        assert.equal(retained.rows[0].video_title, 'Video')
        await db.exec(`select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', false);`)
        assert.equal((await db.query('select * from public.video_notes')).rows.length, 0)
    } finally { await db.close() }
})

test('the prepared upgrade script runs atomically against the original schema and can be applied again', async () => {
    const db = new PGlite()
    try {
        await db.exec(`
            create role authenticated;
            create role anon;
            create role service_role bypassrls;
            create schema auth;
            create table auth.users(id uuid primary key);
            create function auth.uid() returns uuid language sql stable as $$
                select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
            $$;
        `)
        const schema = await fs.readFile(new URL('../supabase-schema.sql', import.meta.url), 'utf8')
        await db.exec(schema.replace('create extension if not exists "uuid-ossp";', '').replaceAll('uuid_generate_v4()', 'gen_random_uuid()'))
        const upgrade = await fs.readFile(new URL('../supabase-upgrade.sql', import.meta.url), 'utf8')
        await db.exec(upgrade)
        await db.exec(upgrade)
        await db.query('select watched_at from public.video_items limit 0')
        await db.query('select video_id, video_title, video_item_id from public.video_notes limit 0')
        await db.query('select category_ids from public.push_subscriptions limit 0')
        await db.query('select import_limit from public.sources limit 0')
        await db.query('select version, input_type from public.video_chats limit 0')
        await db.query('select chat_id, request_id, sequence from public.video_chat_messages limit 0')
    } finally { await db.close() }
})
