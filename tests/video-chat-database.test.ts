import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const alice = '10000000-0000-4000-8000-000000000001'
const bob = '10000000-0000-4000-8000-000000000002'
const source = '30000000-0000-4000-8000-000000000001'
const video = '40000000-0000-4000-8000-000000000001'
const bobVideo = '40000000-0000-4000-8000-000000000003'
const firstChat = '50000000-0000-4000-8000-000000000001'
const secondChat = '50000000-0000-4000-8000-000000000002'
const requestId = '60000000-0000-4000-8000-000000000001'
const followId = '60000000-0000-4000-8000-000000000002'
const migrationName = '20261202061003_video_analysis_chats.sql'

test('chat migrations preserve legacy analyses, isolate owners and atomically append independent conversations', async () => {
    const db = new PGlite()
    try {
        await db.exec(`create role authenticated;
            create role anon;
            create role service_role bypassrls;
            create schema auth;
            create table auth.users(id uuid primary key);
            create function auth.uid() returns uuid language sql stable as $$
                select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
            $$;
            grant usage on schema auth to authenticated, anon;
            insert into auth.users values ('${alice}'), ('${bob}');`)
        const schema = await fs.readFile(new URL('../supabase-schema.sql', import.meta.url), 'utf8')
        await db.exec(schema.replace('create extension if not exists "uuid-ossp";', '').replaceAll('uuid_generate_v4()', 'gen_random_uuid()'))
        const directory = new URL('../supabase/migrations/', import.meta.url)
        for (const name of (await fs.readdir(directory)).filter(name => name.endsWith('.sql') && name < migrationName).sort()) {
            await db.exec(await fs.readFile(new URL(name, directory), 'utf8'))
        }
        await db.exec(`insert into public.sources(id, user_id, type, external_id, title) values
            ('${source}', '${alice}', 'channel', 'alice-channel', 'Alice'),
            ('30000000-0000-4000-8000-000000000002', '${alice}', 'playlist', 'alice-playlist', 'Alice Playlist'),
            ('30000000-0000-4000-8000-000000000003', '${bob}', 'channel', 'bob-channel', 'Bob');
            insert into public.video_items(id, user_id, source_id, video_id, title, published_at) values
            ('${video}', '${alice}', '${source}', 'M7lc1UVf-VE', 'Alice Video', now()),
            ('40000000-0000-4000-8000-000000000002', '${alice}', '30000000-0000-4000-8000-000000000002', 'M7lc1UVf-VE', 'Alice Kopie', now()),
            ('${bobVideo}', '${bob}', '30000000-0000-4000-8000-000000000003', 'M7lc1UVf-VE', 'Bob Video', now());
            insert into public.video_summaries(user_id, video_id, tldr, bullets, why_relevant) values
            ('${alice}', 'M7lc1UVf-VE', 'Alte Zusammenfassung', '{"topics":["Chips"],"facts":["Alter Fakt"],"sources_mentioned":["Alter Quellenhinweis"]}', 'Alte Einordnung'),
            ('${bob}', 'M7lc1UVf-VE', 'BOB_PRIVATE_SUMMARY', '["Alter Listenpunkt"]', null),
            ('${alice}', 'orphan-video', 'Analyse ohne verbliebenes Abo', '["Behalten"]', null);`)
        const upgrade = await fs.readFile(new URL(migrationName, directory), 'utf8')
        await db.exec(upgrade)
        await db.exec(upgrade)
        assert.equal((await db.query('select * from public.video_summaries')).rows.length, 3)
        assert.equal((await db.query('select * from public.video_chats')).rows.length, 3)
        assert.equal((await db.query('select * from public.video_chat_messages')).rows.length, 6)
        const preserved = await db.query<{ content: string }>(`select content from public.video_chat_messages where user_id = '${alice}' and role = 'assistant'`)
        const text = preserved.rows.map(row => row.content).join('\n')
        for (const value of ['Alte Zusammenfassung', 'Alter Fakt', 'Chips', 'Alter Quellenhinweis', 'Alte Einordnung', 'Behalten']) assert.ok(text.includes(value))
        const permissions = await db.query<{ security_definer: boolean, anon_execute: boolean }>(`select p.prosecdef as security_definer,
            has_function_privilege('anon', p.oid, 'execute') as anon_execute from pg_proc p where p.proname = 'append_video_chat_turn'`)
        assert.deepEqual(permissions.rows, [{ security_definer: false, anon_execute: false }])
        await db.exec(`set role authenticated;
            select set_config('request.jwt.claim.sub', '${alice}', false);`)
        const ownChats = await db.query<{ id: string, user_id: string }>('select id, user_id from public.video_chats')
        assert.equal(ownChats.rows.length, 2)
        assert.ok(ownChats.rows.every(row => row.user_id === alice))
        assert.ok(!(await db.query<{ content: string }>('select content from public.video_chat_messages')).rows.some(row => row.content.includes('BOB_PRIVATE')))
        await db.query(`insert into public.video_chats(id, user_id, video_item_id, video_id, video_title, title) values
            ($1, $2, $3, 'M7lc1UVf-VE', 'Alice Video', 'Erster Chat'), ($4, $2, $3, 'M7lc1UVf-VE', 'Alice Video', 'Zweiter Chat')`,
        [firstChat, alice, video, secondChat])
        await assert.rejects(db.query(`insert into public.video_chats(user_id, video_item_id, video_id, video_title, title)
            values ($1, $2, 'M7lc1UVf-VE', 'Foreign', 'Invalid')`, [alice, bobVideo]),
        (error: unknown) => (error as { code: string }).code === '42501')
        const append = (message: string, answer: string, version: number, id = requestId, thread = firstChat) => db.query<{ append_video_chat_turn: number }>(
            'select public.append_video_chat_turn($1::uuid, $2::uuid, $3::integer, $4::text, $5::text, $6::jsonb, $7::jsonb, $8::text)',
            [thread, id, version, message, answer, '[]', JSON.stringify([{ text: answer, thoughtSignature: 'test-signature' }]), 'test-model'])
        assert.equal((await append('Nvidia Frage', 'Erste Antwort', 0)).rows[0].append_video_chat_turn, 1)
        assert.equal((await append('Nvidia Frage', 'Andere Antwort beim Wiederholen', 0)).rows[0].append_video_chat_turn, 1)
        await assert.rejects(append('Veränderter Text', 'Nicht speichern', 0), (error: unknown) => (error as { code: string }).code === '22023')
        await assert.rejects(append('Gegenargumente?', 'Veraltete Version', 0, followId), (error: unknown) => (error as { code: string }).code === '40001')
        await assert.rejects(append('Gegenargumente?', '', 1, followId))
        assert.equal((await db.query('select * from public.video_chat_messages where chat_id = $1', [firstChat])).rows.length, 2)
        assert.equal((await append('Gegenargumente?', 'Folgeantwort', 1, followId)).rows[0].append_video_chat_turn, 2)
        assert.equal((await append('Separate Frage', 'Separate Antwort', 0, requestId, secondChat)).rows[0].append_video_chat_turn, 1)
        const history = await db.query<{ sequence: number, content: string }>('select sequence, content from public.video_chat_messages where chat_id = $1 order by sequence', [firstChat])
        assert.deepEqual(history.rows.map(row => row.sequence), [0, 1, 2, 3])
        assert.equal(history.rows.at(-1)?.content, 'Folgeantwort')
        await db.exec(`select set_config('request.jwt.claim.sub', '${bob}', false);`)
        assert.equal((await db.query('select * from public.video_chats where id = $1', [firstChat])).rows.length, 0)
        assert.equal((await db.query('select * from public.video_chat_messages where chat_id = $1', [firstChat])).rows.length, 0)
        await assert.rejects(append('Foreign', 'Foreign', 2, followId), (error: unknown) => (error as { code: string }).code === '42501')
        await assert.rejects(db.query(`insert into public.video_chat_messages(chat_id, user_id, request_id, sequence, role, content)
            values ($1, $2, $3, 5, 'assistant', 'Foreign')`, [firstChat, bob, followId]))
        await db.exec(`select set_config('request.jwt.claim.sub', '${alice}', false);`)
        await db.query('delete from public.sources where id = $1', [source])
        const retained = await db.query<{ video_item_id: null, version: number }>('select video_item_id, version from public.video_chats where id = $1', [firstChat])
        assert.deepEqual(retained.rows, [{ video_item_id: null, version: 2 }])
        assert.equal((await db.query('select * from public.video_chat_messages where chat_id = $1', [firstChat])).rows.length, 4)
        await db.exec('reset role')
        await db.exec(upgrade)
        assert.equal((await db.query('select * from public.video_chats')).rows.length, 5)
        assert.equal((await db.query('select * from public.video_chat_messages')).rows.length, 12)
        await db.exec('set role anon')
        await assert.rejects(db.query('select * from public.video_chats'))
        await assert.rejects(append('Anon', 'Anon', 2))
    } finally { await db.close() }
})
