import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { NextRequest } from 'next/server'
import { GET, POST } from '../src/app/api/video-chats/route'
import type { buildGeminiChatRequest } from '../src/lib/gemini-video-chat'
import { DEFAULT_VIDEO_PROMPT } from '../src/lib/video-chat'

const userId = '10000000-0000-4000-8000-000000000001'
const otherUser = '10000000-0000-4000-8000-000000000002'
const videoId = '40000000-0000-4000-8000-000000000001'
const duplicateVideoId = '40000000-0000-4000-8000-000000000002'
const foreignVideoId = '40000000-0000-4000-8000-000000000003'
const chatId = '50000000-0000-4000-8000-000000000001'
const secondChatId = '50000000-0000-4000-8000-000000000002'
const foreignChatId = '50000000-0000-4000-8000-000000000003'
const requestId = '60000000-0000-4000-8000-000000000001'
const secondRequestId = '60000000-0000-4000-8000-000000000002'
type Row = Record<string, unknown>

function database(context: TestContext) {
    const env = { NEXT_PUBLIC_SUPABASE_URL: 'http://noyoutube.test', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-key', GEMINI_API_KEY: 'test-gemini-key', GEMINI_MODEL: 'test-model' }
    const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]))
    Object.assign(process.env, env)
    context.after(() => { for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
    } })
    const video = { id: videoId, user_id: userId, video_id: 'M7lc1UVf-VE', title: 'Eigenes Video', description: 'Eigener Kontext https://example.com/report',
        duration: 'PT10M', channel_title: 'Eigener Kanal' }
    const videos: Row[] = [video, { ...video, id: duplicateVideoId }, { ...video, id: foreignVideoId, user_id: otherUser, description: 'FOREIGN_SECRET' }]
    const chats: Row[] = [{ id: foreignChatId, user_id: otherUser, video_id: video.video_id, video_description: 'FOREIGN_SECRET', version: 0 }]
    const messages: Row[] = []
    const modelRequests: ReturnType<typeof buildGeminiChatRequest>[] = []
    const control = { modelFails: false, saveFails: false, missingTables: false, finishReason: 'STOP' }
    context.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input))
        const body = JSON.parse(String(init?.body || '{}')) as Row
        const json = (value: unknown, status = 200) => Response.json(value, { status })
        if (url.hostname === 'generativelanguage.googleapis.com') {
            assert.equal(url.searchParams.has('key'), false)
            assert.equal(new Headers(init?.headers).get('x-goog-api-key'), 'test-gemini-key')
            modelRequests.push(body as ReturnType<typeof buildGeminiChatRequest>)
            if (control.modelFails) return json({ error: 'Quota exhausted' }, 429)
            return json({ modelVersion: 'test-model', candidates: [{ finishReason: control.finishReason, content: { parts: [
                { text: 'Secret reasoning', thought: true }, { text: 'Antwort auf die Frage [V 00:20] und Beleg [Q1].', thoughtSignature: 'signed-answer' },
            ] } }] })
        }
        if (url.pathname === '/auth/v1/user') return json({ id: userId, aud: 'authenticated', role: 'authenticated' })
        const table = url.pathname.split('/').pop()!
        if (control.missingTables && ['video_chats', 'video_chat_messages'].includes(table)) return json({ code: '42P01' }, 404)
        if (table === 'append_video_chat_turn') {
            const chat = chats.find(row => row.id === body.p_chat_id && row.user_id === userId)!
            if (chat.version !== body.p_expected_version) return json({ code: '40001' }, 409)
            if (control.saveFails) return json({ code: 'XX000' }, 503)
            const common = { chat_id: chat.id, user_id: userId, request_id: body.p_request_id, created_at: new Date().toISOString() }
            messages.push({ ...common, id: `u-${messages.length}`, role: 'user', content: body.p_user_content, sequence: Number(chat.version) * 2, sources: [], provider_parts: null },
                { ...common, id: `a-${messages.length}`, role: 'assistant', content: body.p_assistant_content, sequence: Number(chat.version) * 2 + 1,
                    sources: body.p_sources, provider_parts: body.p_provider_parts })
            chat.version = Number(chat.version) + 1
            chat.updated_at = new Date().toISOString()
            return json(chat.version)
        }
        if (init?.method === 'POST' && table === 'video_chats') {
            assert.equal(body.user_id, userId)
            if (chats.some(row => row.id === body.id)) return json({ code: '23505' }, 409)
            const chat = { version: 0, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...body }
            chats.push(chat)
            return json(chat)
        }
        assert.equal(url.searchParams.get('user_id'), `eq.${userId}`)
        const rows = table === 'video_items' ? videos : table === 'video_chats' ? chats : table === 'video_chat_messages' ? messages : null
        assert.ok(rows, `Unexpected table ${table}`)
        const filtered = rows.filter(row => [...url.searchParams].every(([key, value]) => !value.startsWith('eq.') || String(row[key]) === value.slice(3)))
            .sort((a, b) => table === 'video_chat_messages' ? Number(a.sequence) - Number(b.sequence) : String(b.updated_at).localeCompare(String(a.updated_at)))
        const offset = Number(url.searchParams.get('offset') || 0)
        return json(filtered.slice(offset, offset + Number(url.searchParams.get('limit') || 1000)))
    })
    return { chats, messages, modelRequests, control }
}

const get = (query: string, authenticated = true) => new NextRequest(`http://localhost/api/video-chats?${query}`, {
    headers: authenticated ? { Authorization: 'Bearer test-session' } : {},
})
const post = (body: Record<string, unknown>, authenticated = true) => new NextRequest('http://localhost/api/video-chats', {
    method: 'POST', headers: authenticated ? { Authorization: 'Bearer test-session' } : {}, body: JSON.stringify(body),
})
const first = { chatId, requestId, videoItemId: videoId, message: 'Fasse die Thesen zu Nvidia zusammen und gib Quellen an.', expectedVersion: 0 }

test('a custom prompt starts a saved chat and follow ups reuse only its complete history and video', async context => {
    const db = database(context)
    const response = await POST(post({ ...first, userId: otherUser, history: [{ content: 'FORGED_HISTORY' }] }))
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'private, no-store')
    const result = await response.json()
    assert.equal(result.chat.version, 1)
    assert.equal(result.messages.length, 2)
    assert.equal(result.messages[0].content, first.message)
    assert.equal(result.messages[1].sources.length, 3)
    assert.equal(JSON.stringify(result).includes('Secret reasoning'), false)
    assert.equal(JSON.stringify(result).includes('thoughtSignature'), false)
    const second = await POST(post({ chatId, requestId: secondRequestId, expectedVersion: 1, message: 'Welche Gegenargumente gibt es?' }))
    assert.equal(second.status, 200)
    assert.equal((await second.json()).messages.length, 4)
    assert.equal(db.modelRequests[1].contents.length, 3)
    assert.equal(JSON.stringify(db.modelRequests).includes('FOREIGN_SECRET'), false)
    assert.equal(JSON.stringify(db.modelRequests).includes('FORGED_HISTORY'), false)
    assert.ok(JSON.stringify(db.modelRequests[1].contents[1]).includes('signed-answer'))
})

test('multiple chats for one video and duplicate imports remain separate and persist on reload', async context => {
    const db = database(context)
    await POST(post(first))
    await POST(post({ ...first, chatId: secondChatId, message: 'Andere Frage', inputType: 'description' }))
    const list = await (await GET(get(`videoItemId=${duplicateVideoId}`))).json()
    assert.equal(list.chats.length, 2)
    const detail = await (await GET(get(`chatId=${chatId}`))).json()
    assert.equal(detail.messages[0].content, first.message)
    assert.equal(detail.messages.length, 2)
    assert.equal(db.modelRequests[1].contents.flatMap(content => content.parts).some(part => 'fileData' in part), false)
    assert.equal(db.chats.filter(chat => chat.user_id === userId).length, 2)
})

test('network retries reuse a completed turn and stale versions cannot create extra model calls', async context => {
    const db = database(context)
    await POST(post(first))
    delete process.env.GEMINI_API_KEY
    assert.equal((await POST(post(first))).status, 200)
    assert.equal((await POST(post({ ...first, requestId: secondRequestId, message: 'Neue Frage' }))).status, 409)
    assert.equal(db.modelRequests.length, 1)
    assert.equal(db.messages.length, 2)
})

test('authentication, validation and ownership prevent access to other peoples videos or chats', async context => {
    const db = database(context)
    assert.equal((await GET(get(`chatId=${chatId}`, false))).status, 401)
    assert.equal((await POST(post(first, false))).status, 401)
    assert.equal((await GET(get(`chatId=${foreignChatId}`))).status, 404)
    assert.equal((await GET(get(`videoItemId=${foreignVideoId}`))).status, 404)
    assert.equal((await POST(post({ ...first, videoItemId: foreignVideoId }))).status, 404)
    assert.equal((await POST(post({ ...first, chatId: foreignChatId }))).status, 404)
    for (const change of [{ message: 'a'.repeat(4001) }, { chatId: 'invalid' }, { expectedVersion: -1 }, { inputType: 'anything' }]) {
        assert.equal((await POST(post({ ...first, ...change }))).status, 400)
    }
    assert.equal(db.modelRequests.length, 0)
    assert.equal(db.messages.length, 0)
})

test('provider errors retain the first prompt and retries finish the same chat without duplicate messages', async context => {
    const db = database(context)
    db.control.modelFails = true
    const failed = await POST(post(first))
    assert.equal(failed.status, 429)
    assert.equal((await failed.json()).chat.id, chatId)
    assert.equal(db.messages.length, 0)
    const retained = await (await GET(get(`chatId=${chatId}`))).json()
    assert.equal(retained.chat.initial_prompt, first.message)
    db.control.modelFails = false
    assert.equal((await POST(post(first))).status, 200)
    assert.equal(db.messages.length, 2)
    assert.equal(db.chats.filter(chat => chat.user_id === userId).length, 1)
})

test('an unsaved model answer can still be copied without pretending that the turn was stored', async context => {
    const db = database(context)
    db.control.saveFails = true
    const response = await POST(post(first))
    assert.equal(response.status, 503)
    const data = await response.json()
    assert.ok(data.draftReply.content.includes('Antwort auf die Frage'))
    assert.equal(data.draftReply.sources.length, 3)
    assert.equal(data.chat.version, 0)
    assert.equal(db.messages.length, 0)
})

test('missing database upgrades and incomplete provider answers never claim a saved analysis', async context => {
    const db = database(context)
    db.control.missingTables = true
    const missing = await GET(get(`videoItemId=${videoId}`))
    assert.equal(missing.status, 503)
    assert.match((await missing.json()).error, /Datenbankupdate/)
    db.control.missingTables = false
    db.control.finishReason = 'MAX_TOKENS'
    assert.equal((await POST(post(first))).status, 502)
    assert.equal(db.messages.length, 0)
})

test('the first prompt is optional while empty follow ups cannot create another turn', async context => {
    const db = database(context)
    const response = await POST(post({ ...first, message: '' }))
    assert.equal(response.status, 200)
    assert.equal((await response.json()).messages[0].content, DEFAULT_VIDEO_PROMPT)
    assert.equal((await POST(post({ chatId, requestId: secondRequestId, expectedVersion: 1, message: '  ' }))).status, 400)
    assert.equal(db.modelRequests.length, 1)
})

test('chat lists paginate and long conversations load their complete ordered history', async context => {
    const db = database(context)
    const ids = Array.from({ length: 55 }, (_, index) => `70000000-0000-4000-8000-${String(index).padStart(12, '0')}`)
    for (const [index, id] of ids.entries()) db.chats.push({ id, user_id: userId, video_id: 'M7lc1UVf-VE', video_title: 'Eigenes Video',
        title: `Chat ${index}`, version: index === 0 ? 300 : 0, input_type: 'video', initial_prompt: '', created_at: '2026-12-01', updated_at: '2026-12-01' })
    for (let sequence = 0; sequence < 600; sequence += 1) db.messages.push({ id: `message-${sequence}`, chat_id: ids[0], user_id: userId,
        request_id: requestId, sequence, role: sequence % 2 ? 'assistant' : 'user', content: `Nachricht ${sequence}`, sources: [], created_at: '2026-12-01' })
    const pageOne = await (await GET(get(`videoItemId=${videoId}`))).json()
    const pageTwo = await (await GET(get(`videoItemId=${videoId}&offset=${pageOne.nextOffset}`))).json()
    assert.equal(pageOne.chats.length, 50)
    assert.equal(pageTwo.chats.length, 5)
    assert.equal(pageTwo.nextOffset, null)
    assert.equal(new Set([...pageOne.chats, ...pageTwo.chats].map(chat => chat.id)).size, 55)
    const history = await (await GET(get(`chatId=${ids[0]}`))).json()
    assert.equal(history.messages.length, 600)
    assert.equal(history.messages.at(-1).sequence, 599)
    assert.equal(db.modelRequests.length, 0)
})
