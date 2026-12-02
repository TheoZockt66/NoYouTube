import assert from 'node:assert/strict'
import test from 'node:test'
import { descriptionSources, formatChatMessage, formatVideoChat, prepareChatReply, type VideoChatContext, type StoredChatMessage } from '../src/lib/video-chat'
import { buildGeminiChatRequest, generateVideoChatReply } from '../src/lib/gemini-video-chat'

const chat = { video_id: 'M7lc1UVf-VE', video_title: 'Thesen zu Nvidia', video_description: 'Bericht https://example.com/report. https://example.com/report',
    video_duration: 'PT10M', channel_title: 'Eigener Kanal', input_type: 'video' } as VideoChatContext

function storedMessage(sequence: number, content: string, providerParts: StoredChatMessage['provider_parts'] = null): StoredChatMessage {
    return { id: `message-${sequence}`, chat_id: 'test-chat', request_id: `request-${Math.floor(sequence / 2)}`,
        sequence, role: sequence % 2 === 0 ? 'user' : 'assistant', content, sources: [],
        provider_parts: providerParts, created_at: '2026-12-02T08:00:00Z' }
}

test('references use only the supplied video, valid timestamps and actual description links', () => {
    const reply = prepareChatReply('These [V 02:35]. Beleg [Q1]. Wiederholung [Q1]. Unbekannt [Q9]. Zu spät [V 11:00].', chat)
    assert.match(reply.content, /These \[2\]/)
    assert.match(reply.content, /Beleg \[3\]/)
    assert.match(reply.content, /Quelle nicht belegt/)
    assert.match(reply.content, /Zeitpunkt nicht belegt/)
    assert.equal(reply.sources.length, 3)
    assert.equal(reply.sources[1].url, 'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=155')
    assert.equal(reply.sources[2].url, 'https://example.com/report')
    assert.equal(reply.sources[2].kind, 'description')
    assert.deepEqual(descriptionSources('javascript:alert(1) https://person:secret@example.com https://example.com/report'),
        [{ title: 'example.com', url: 'https://example.com/report', kind: 'description' }])
})

test('description analysis cannot present invented video timestamps as evidence', () => {
    const reply = prepareChatReply('Aussage [V 00:20] [Q1]', { ...chat, input_type: 'description' })
    assert.match(reply.content, /Zeitpunkt nicht belegt/)
    assert.ok(reply.sources.every(source => source.kind === 'description'))
    assert.equal(reply.sources.length, 2)
})

test('copying an answer or a complete chat includes usable source URLs as plain text', () => {
    const reply = prepareChatReply('Die These [V 00:20] wird eingeordnet. [Q1]', chat)
    const copied = formatChatMessage(reply)
    assert.match(copied, /Quellen\n1\./)
    assert.ok(copied.includes('&t=20'))
    assert.ok(copied.includes('https://example.com/report'))
    assert.equal(copied.startsWith('{'), false)
    const full = formatVideoChat('Thesen zu Nvidia', [
        storedMessage(0, 'Fasse die Thesen zusammen'),
        { ...storedMessage(1, reply.content), sources: reply.sources },
    ])
    assert.ok(full.includes('Du\nFasse die Thesen zusammen'))
    assert.ok(full.includes('KI\nDie These'))
    assert.ok(full.includes('https://example.com/report'))
})

test('follow up requests contain the same video and full conversation, preserving model signatures', () => {
    const history = [
        storedMessage(0, 'Die erste Frage'),
        storedMessage(1, 'Die erste Antwort', [{ text: 'Originalantwort [V 00:20]', thoughtSignature: 'test-signature' }]),
    ]
    const request = buildGeminiChatRequest(chat, history, 'Welche Gegenargumente gibt es?')
    assert.deepEqual(request.contents.map(content => content.role), ['user', 'model', 'user'])
    assert.equal(request.contents.flatMap(content => content.parts).filter(part => 'fileData' in part).length, 1)
    assert.deepEqual(request.contents[1].parts, history[1].provider_parts)
    assert.match(JSON.stringify(request.contents.at(-1)), /Gegenargumente/)
    const description = buildGeminiChatRequest({ ...chat, input_type: 'description' }, [], 'Zusammenfassen')
    assert.equal(description.contents.flatMap(content => content.parts).some(part => 'fileData' in part), false)
    assert.match(description.systemInstruction.parts[0].text, /ausschließlich Titel und Beschreibung/)
})

test('provider reasoning is excluded while signed answer parts are retained for subsequent turns', async context => {
    const previousKey = process.env.GEMINI_API_KEY
    process.env.GEMINI_API_KEY = 'local-test-key'
    context.after(() => { if (previousKey === undefined) delete process.env.GEMINI_API_KEY
        else process.env.GEMINI_API_KEY = previousKey })
    context.mock.method(globalThis, 'fetch', async () => Response.json({ modelVersion: 'test-model', candidates: [{ finishReason: 'STOP', content: { parts: [
        { text: 'Private reasoning', thought: true }, { text: 'Öffentliche Antwort [Q1]', thoughtSignature: 'signed-part' },
    ] } }] }))
    const response = await generateVideoChatReply(chat, [], 'Zusammenfassen')
    assert.equal(response.content.includes('Private reasoning'), false)
    assert.deepEqual(response.providerParts, [{ text: 'Öffentliche Antwort [Q1]', thoughtSignature: 'signed-part' }])
    assert.equal(response.model, 'test-model')
})
