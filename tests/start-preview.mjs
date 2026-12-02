// Local test data only. This server never connects to the configured Supabase project.
import http from 'node:http'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'

const userId = '10000000-0000-4000-8000-000000000001'
const techId = '20000000-0000-4000-8000-000000000001'
const musicId = '20000000-0000-4000-8000-000000000002'
const sourceId = '30000000-0000-4000-8000-000000000001'
const playlistId = '30000000-0000-4000-8000-000000000002'
const musicSourceId = '30000000-0000-4000-8000-000000000003'
const now = new Date().toISOString()
const categories = [
    { id: techId, user_id: userId, name: 'Technik', color: '#0A84FF', position: 0, exclude_shorts: true },
    { id: musicId, user_id: userId, name: 'Musik', color: '#00C853', position: 1, exclude_shorts: true },
]
const sources = [
    { id: sourceId, user_id: userId, title: 'Testkanal', type: 'channel', external_id: `UC${'testchannel'.padEnd(22, '0')}`, active: true,
        last_sync_at: now, exclude_shorts: null, error_count: 0, created_at: now },
    { id: playlistId, user_id: userId, title: 'Testplaylist', type: 'playlist', external_id: 'PLtest', active: true,
        last_sync_at: now, exclude_shorts: null, error_count: 0, created_at: now },
    { id: musicSourceId, user_id: userId, title: 'Musikkanal', type: 'channel', external_id: `UC${'music'.padEnd(22, '0')}`, active: true,
        last_sync_at: now, exclude_shorts: null, error_count: 0, created_at: now },
]
let links = sources.map(source => ({ id: source.id + ':link', source_id: source.id, category_id: source.id === musicSourceId ? musicId : techId }))
const makeVideo = (id, videoId, source, title, extra = {}) => ({
    id, video_id: videoId, user_id: userId, source_id: source, title, channel_title: 'Testkanal',
    published_at: now, created_at: now, duration: 'PT10M', watched: false, watched_at: null, bookmarked: false, hidden: false,
    thumbnail_high_url: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`, url: `https://www.youtube.com/watch?v=${videoId}`, ...extra,
    description: 'Weitere Angaben: https://example.com/nvidia-report',
})
let videos = [
    makeVideo('40000000-0000-4000-8000-000000000001', 'M7lc1UVf-VE', sourceId, 'Player und Technik entdecken'),
    makeVideo('40000000-0000-4000-8000-000000000002', 'M7lc1UVf-VE', playlistId, 'Player und Technik entdecken'),
    makeVideo('40000000-0000-4000-8000-000000000003', 'aqz-KE-bpKQ', sourceId, 'Ein Film für später', { bookmarked: true }),
    makeVideo('40000000-0000-4000-8000-000000000004', 'shortvideo1', sourceId, 'Kurz erklärt #shorts', { duration: 'PT45S' }),
    ...Array.from({ length: 28 }, (_, index) => makeVideo(`sample-${index}`, `tech${String(index).padStart(7, '0')}`, sourceId, `Technik Archiv ${index + 1}`, {
        published_at: new Date(Date.parse(now) - (index + 1) * 86400000).toISOString(),
    })),
    makeVideo('music-item', 'music000001', musicSourceId, 'Musik aus der anderen Kategorie'),
]
const notes = []
const logs = []
const chats = []
const chatMessages = []
const geminiRequests = []
let failNextGemini = false
let failNextChatSave = false
const channelArchive = [...videos.filter(video => video.source_id === sourceId).map(video => ({
    videoId: video.video_id, title: video.title, publishedAt: video.published_at,
})), ...Array.from({ length: 80 }, (_, index) => ({
    videoId: `hist${String(index).padStart(7, '0')}`, title: `Älteres Archivvideo ${index + 1}`,
    publishedAt: new Date(Date.parse(now) - (index + 40) * 86400000).toISOString(),
}))]
let upstreamCalls = 0
let failNextUpstream = false
const discoveryChannels = [
    { id: sources[0].external_id, title: 'Testkanal', handle: '@testkanal', description: 'Technik verstehen und Neues entdecken.', color: '#0A84FF' },
    { id: `UC${'a'.repeat(22)}`, title: 'Wissen mit Anna', handle: '@wissenmitanna', description: 'Wissenschaft und Hintergründe verständlich erklärt.', color: '#845EF7' },
    { id: `UC${'b'.repeat(22)}`, title: 'Wissen im Alltag', handle: '@wissenimalltag', description: 'Neugierige Fragen und ausführliche Antworten aus dem Alltag.', color: '#00A67D' },
]
const channelItem = channel => ({ id: channel.id, snippet: { title: channel.title, customUrl: channel.handle, description: channel.description,
    thumbnails: { medium: { url: `http://127.0.0.1:54329/__test/avatar?${new URLSearchParams({ name: channel.title[0], color: channel.color })}` } } },
    contentDetails: { relatedPlaylists: { uploads: `UU${channel.id.slice(2)}` } } })
const user = { id: userId, aud: 'authenticated', role: 'authenticated', email: 'test@noyoutube.local',
    app_metadata: { provider: 'email' }, user_metadata: {}, created_at: now }
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: userId, aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 86400 })}.local-test-signature`

function decorateSource(source) {
    return { ...source, source_categories: links.filter(link => link.source_id === source.id).map(link => ({
        ...link, category: categories.find(category => category.id === link.category_id),
    })) }
}

const server = http.createServer(async (request, response) => {
    response.setHeader('Access-Control-Allow-Origin', 'http://localhost:3100')
    response.setHeader('Access-Control-Allow-Headers', '*')
    response.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PATCH, DELETE, OPTIONS')
    response.setHeader('Access-Control-Expose-Headers', 'Content-Range')
    if (request.method === 'OPTIONS') { response.writeHead(204)
        return response.end() }
    const url = new URL(request.url, 'http://127.0.0.1:54329')
    const buffers = []
    for await (const buffer of request) buffers.push(buffer)
    let body = {}
    try { body = JSON.parse(Buffer.concat(buffers).toString() || '{}') } catch {}
    function send(data, status = 200) {
        response.writeHead(status, { 'Content-Type': 'application/json' })
        response.end(request.method === 'HEAD' ? undefined : JSON.stringify(data))
    }
    if (url.pathname === '/auth/v1/token') return send({ access_token: token, refresh_token: 'local-refresh',
        expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, token_type: 'bearer', user })
    if (url.pathname === '/auth/v1/user') return send(user)
    if (url.pathname === '/auth/v1/logout') return send({})
    if (url.pathname === '/__test/state') return send({ upstreamCalls, notes, videos, sources, categories, links, chats, chatMessages, geminiRequests })
    if (url.pathname === '/__test/config' && request.method === 'POST') {
        failNextUpstream = body.failNextUpstream === true
        failNextGemini = body.failNextGemini === true
        failNextChatSave = body.failNextChatSave === true
        return send({})
    }
    if (url.pathname === '/__test/avatar') {
        const colors = ['#0A84FF', '#845EF7', '#00A67D']
        const color = colors.includes(url.searchParams.get('color')) ? url.searchParams.get('color') : colors[0]
        const letter = url.searchParams.get('name') === 'T' ? 'T' : 'W'
        response.writeHead(200, { 'Content-Type': 'image/svg+xml' })
        return response.end(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" rx="48" fill="${color}"/><text x="48" y="62" text-anchor="middle" fill="white" font-family="Arial" font-size="42">${letter}</text></svg>`)
    }
    if (url.pathname === '/__upstream') {
        const upstream = new URL(url.searchParams.get('url'))
        if (upstream.hostname === 'generativelanguage.googleapis.com') {
            geminiRequests.push(body)
            if (failNextGemini) { failNextGemini = false
                return send({ error: 'Local test quota failure' }, 429) }
            const prompt = body.contents.at(-1).parts.filter(part => part.text).at(-1).text.split('Nachricht:\n').at(-1)
            const video = body.contents.some(content => content.parts.some(part => part.fileData))
            return send({ modelVersion: 'local-gemini-test', candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [
                { thought: true, text: 'Internal test reasoning must never be shown' },
                { text: `${body.contents.length > 1 ? 'Folgeantwort' : 'Testanalyse'}: ${prompt}\n\n1. Die These wird anhand der bereitgestellten Daten eingeordnet.${video ? ' [V 00:20]' : ''}\n\n2. Verlinkte Angaben stehen in der Videobeschreibung. [Q1]`, thoughtSignature: 'local-test-signature' },
            ] } }] })
        }
        if (upstream.pathname.endsWith('/search')) {
            const query = (upstream.searchParams.get('q') || '').toLocaleLowerCase()
            if (query === 'langsam') await new Promise(resolve => setTimeout(resolve, 800))
            return send({ items: discoveryChannels.filter(channel => query === 'langsam' || query === 'kanal'
                || `${channel.title} ${channel.handle}`.toLocaleLowerCase().includes(query)).map(channel => ({ id: { channelId: channel.id } })) })
        }
        if (upstream.pathname.endsWith('/channels')) {
            const handle = upstream.searchParams.get('forHandle')?.replace(/^@/, '').toLocaleLowerCase()
            const ids = (upstream.searchParams.get('id') || '').split(',')
            return send({ items: discoveryChannels.filter(channel => handle ? channel.handle.slice(1).toLocaleLowerCase() === handle : ids.includes(channel.id)).map(channelItem) })
        }
        if (upstream.pathname.endsWith('/playlists')) return send({ items: [{ id: upstream.searchParams.get('id'), snippet: {
            title: upstream.searchParams.get('id') === 'PLtest' ? 'Testplaylist' : 'Neue Wissensplaylist', description: 'Ausgewählte Videos zum Lernen.', thumbnails: {},
        } }] })
        if (upstream.pathname.endsWith('/videos')) return send({ items: (upstream.searchParams.get('id') || '').split(',').map(id => ({
            id, contentDetails: { duration: id === 'shortvideo1' ? 'PT45S' : 'PT10M' },
        })) })
        upstreamCalls += 1
        if (failNextUpstream) {
            failNextUpstream = false
            return send({ error: 'Temporary upstream failure for local validation' }, 503)
        }
        const music = upstream.searchParams.get('channel_id') === sources.find(source => source.id === musicSourceId).external_id
        const incoming = [{ videoId: `${music ? 'mus' : 'new'}${String(Math.ceil(upstreamCalls / 3)).padStart(8, '0')}`, title: music ? 'Frisch aus dem Musikkanal' : 'Frisch von YouTube eingelesen',
            publishedAt: new Date().toISOString() }]
        const upstreamVideos = [...videos.filter(video => video.source_id === (music ? musicSourceId : sourceId) && !/^(new|mus\d)/.test(video.video_id)).slice(0, 5)
            .map(video => ({ videoId: video.video_id, title: video.title, publishedAt: video.published_at })), ...incoming]
        if (upstream.pathname.endsWith('/playlistItems')) {
            const start = Number(upstream.searchParams.get('pageToken') || 0)
            const max = Number(upstream.searchParams.get('maxResults') || 50)
            return send({ items: channelArchive.slice(start, start + max).map(video => ({ snippet: {
            title: video.title, publishedAt: video.publishedAt, description: '', channelTitle: 'Testkanal', channelId: 'test-channel',
            resourceId: { videoId: video.videoId }, thumbnails: {},
        }, contentDetails: { videoPublishedAt: video.publishedAt } })), nextPageToken: start + max < channelArchive.length ? String(start + max) : undefined })
        }
        if (upstream.pathname === '/feeds/videos.xml') {
            response.writeHead(200, { 'Content-Type': 'application/atom+xml' })
            return response.end(`<feed><title>Testkanal</title>${upstreamVideos.map(video => `<entry><yt:videoId>${video.videoId}</yt:videoId><title>${video.title}</title><yt:channelId>test-channel</yt:channelId><author><name>Testkanal</name></author><published>${video.publishedAt}</published></entry>`).join('')}</feed>`)
        }
        return send({ error: 'Not available in the local preview' }, 404)
    }
    if (url.pathname === '/rest/v1/rpc/save_source_settings' || url.pathname === '/rest/v1/rpc/save_source_settings_with_import') {
        const source = sources.find(source => source.id === body.p_source_id)
        Object.assign(source, { title: body.p_title, title_filter: body.p_title_filter, exclude_shorts: body.p_exclude_shorts })
        if (url.pathname.endsWith('save_source_settings_with_import')) source.import_limit = body.p_import_limit
        links = links.filter(link => link.source_id !== source.id).concat(body.p_category_ids.map(category_id => ({ source_id: source.id, category_id })))
        return send(null)
    }
    if (url.pathname === '/rest/v1/rpc/append_video_chat_turn') {
        const chat = chats.find(chat => chat.id === body.p_chat_id && chat.user_id === userId)
        if (!chat) return send({ code: '42501' }, 403)
        if (chatMessages.some(message => message.chat_id === chat.id && message.request_id === body.p_request_id && message.role === 'assistant')) return send(chat.version)
        if (chat.version !== body.p_expected_version) return send({ code: '40001' }, 409)
        if (failNextChatSave) { failNextChatSave = false
            return send({ code: 'XX000' }, 503) }
        const created = new Date().toISOString()
        const common = { chat_id: chat.id, user_id: userId, request_id: body.p_request_id, created_at: created }
        chatMessages.push({ ...common, id: randomUUID(), sequence: chat.version * 2, role: 'user', content: body.p_user_content, sources: [], provider_parts: null },
            { ...common, id: randomUUID(), sequence: chat.version * 2 + 1, role: 'assistant', content: body.p_assistant_content,
                sources: body.p_sources, provider_parts: body.p_provider_parts, model_version: body.p_model_version })
        if (!chat.version) { chat.title = body.p_user_content.replace(/\s+/gu, ' ').slice(0, 80)
            chat.initial_prompt = body.p_user_content }
        chat.version += 1
        chat.updated_at = created
        return send(chat.version)
    }
    const table = url.pathname.split('/').pop()
    if (request.method === 'POST' && table === 'video_chats') {
        if (chats.some(chat => chat.id === body.id)) return send({ code: '23505' }, 409)
        const chat = { version: 0, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...body }
        chats.push(chat)
        return send(chat)
    }
    if (request.method === 'POST' && table === 'sources') {
        if (sources.some(source => source.user_id === body.user_id && source.external_id === body.external_id)) return send({ code: '23505', message: 'Already subscribed' }, 409)
        const source = { id: randomUUID(), created_at: new Date().toISOString(), error_count: 0, last_sync_at: null, ...body }
        sources.push(source)
        return send(request.headers.accept?.includes('application/vnd.pgrst.object+json') ? source : [source])
    }
    if (request.method === 'POST' && table === 'categories') {
        if (categories.some(category => category.user_id === body.user_id && category.name === body.name)) return send({ code: '23505', message: 'Category exists' }, 409)
        const category = { id: randomUUID(), created_at: new Date().toISOString(), ...body }
        categories.push(category)
        return send(request.headers.accept?.includes('application/vnd.pgrst.object+json') ? category : [category])
    }
    if (request.method === 'POST' && table === 'source_categories') {
        const assignments = (Array.isArray(body) ? body : [body]).map(assignment => ({ id: randomUUID(), ...assignment }))
        links.push(...assignments)
        return send(assignments)
    }
    let rows = table === 'categories' ? categories : table === 'sources' ? sources
        : table === 'source_categories' ? links : table === 'video_items' ? videos : table === 'video_notes' ? notes : table === 'sync_logs' ? logs
        : table === 'video_chats' ? chats : table === 'video_chat_messages' ? chatMessages : []
    rows = rows.filter(row => [...url.searchParams].every(([key, value]) => {
        if (value.startsWith('eq.') && !key.includes('.') && key in row) return String(row[key]) === value.slice(3)
        return true
    }))
    if (table === 'video_items') {
        rows = rows.filter(row => {
            const source = sources.find(source => source.id === row.source_id)
            const type = url.searchParams.get('source.type')
            const category = url.searchParams.get('source.source_categories.category_id')
            if (type && source.type !== type.slice(3)) return false
            if (category && !links.some(link => link.source_id === source.id && link.category_id === category.slice(3))) return false
            const search = url.searchParams.get('or')?.match(/title\.ilike\.%(.+?)%,/)?.[1]
            return !search || search.toLocaleLowerCase().split('%').every(word => `${row.title} ${row.channel_title}`.toLocaleLowerCase().includes(word))
        })
    }
    if (request.method === 'PATCH') {
        rows.forEach(row => Object.assign(row, body))
        return send(request.headers.accept?.includes('application/vnd.pgrst.object+json') ? rows[0] || null : rows)
    }
    if (request.method === 'DELETE') {
        if (table === 'video_items') videos = videos.filter(row => !rows.includes(row))
        if (table === 'sources') {
            rows.forEach(row => sources.splice(sources.indexOf(row), 1))
            links = links.filter(link => !rows.some(row => row.id === link.source_id))
        }
        return send([])
    }
    if (request.method === 'POST' && table === 'video_notes') {
        const note = { id: randomUUID(), created_at: new Date().toISOString(), ...body }
        notes.push(note)
        return send(request.headers.accept?.includes('application/vnd.pgrst.object+json') ? note : [note])
    }
    if (request.method === 'POST' && table === 'sync_logs') {
        const log = { id: randomUUID(), ...body }
        logs.push(log)
        return send(log)
    }
    if (request.method === 'POST' && table === 'video_items') {
        const created = []
        for (const value of Array.isArray(body) ? body : [body]) {
            if (videos.some(video => video.video_id === value.video_id && video.source_id === value.source_id)) continue
            const video = { ...makeVideo(randomUUID(), value.video_id, value.source_id, value.title), ...value }
            videos.push(video)
            created.push(video)
        }
        return send(created)
    }
    const order = (url.searchParams.get('order') || '').split(',').map(value => value.split('.'))
    rows = [...rows].sort((a, b) => {
        for (const [field, direction] of order) {
            const difference = typeof a[field] === 'number' && typeof b[field] === 'number'
                ? a[field] - b[field] : String(a[field] || '').localeCompare(String(b[field] || ''))
            if (difference) return direction === 'desc' ? -difference : difference
        }
        return 0
    })
    const count = rows.length
    const offset = Number(url.searchParams.get('offset') || 0)
    const limit = Number(url.searchParams.get('limit') || count)
    rows = rows.slice(offset, offset + limit)
    if (table === 'sources') rows = rows.map(decorateSource)
    if (table === 'video_items') rows = rows.map(row => ({ ...row, source: decorateSource(sources.find(source => source.id === row.source_id)) }))
    if (table === 'source_categories') rows = rows.map(row => ({ ...row, category: categories.find(category => category.id === row.category_id) }))
    response.setHeader('Content-Range', `0-${Math.max(0, count - 1)}/${count}`)
    const single = request.headers.accept?.includes('application/vnd.pgrst.object+json')
    return send(single ? rows[0] || null : rows)
})

server.listen(54329, '127.0.0.1', () => {
    const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--port', '3100'], {
        env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54329',
            NEXT_PUBLIC_SUPABASE_ANON_KEY: 'local-test-publishable-key', SUPABASE_SERVICE_ROLE_KEY: '',
            NEXT_PUBLIC_VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '', CRON_SECRET: '', YOUTUBE_API_KEY: 'local-test-key',
            GEMINI_API_KEY: 'local-test-gemini-key', GEMINI_MODEL: 'local-gemini-test',
            NOYOUTUBE_TEST_UPSTREAM: '1', NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --import=${new URL('./mock-youtube.mjs', import.meta.url).href}` }, stdio: 'inherit',
    })
    const stop = () => { app.kill()
        server.close()
        process.exit() }
    process.on('SIGINT', stop)
    process.on('SIGTERM', stop)
    app.on('exit', () => { server.close() })
})
