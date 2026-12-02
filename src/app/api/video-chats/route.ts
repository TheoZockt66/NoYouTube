import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/server-auth'
import { MAX_CHAT_PROMPT_LENGTH } from '@/lib/video-chat'
import { listVideoChats, readVideoChat, sendVideoChatMessage, UUID_PATTERN, VideoChatError } from '@/lib/video-chat-server'
import { GeminiVideoError } from '@/lib/gemini-video-chat'

export const maxDuration = 180
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })

function failure(error: unknown) {
    if (error instanceof VideoChatError) return json({ error: error.message, ...error.extra }, error.status)
    if (error instanceof GeminiVideoError) return json({ error: error.message }, error.status)
    return json({ error: 'Der Chat konnte nicht verarbeitet werden. Dein Prompt bleibt erhalten.' }, 503)
}

export async function GET(request: NextRequest) {
    const auth = await authenticateRequest(request)
    if (auth instanceof NextResponse) return auth
    const chatId = request.nextUrl.searchParams.get('chatId')
    const videoItemId = request.nextUrl.searchParams.get('videoItemId')
    try {
        if (chatId !== null) {
            if (!UUID_PATTERN.test(chatId)) return json({ error: 'Ungültige Chatkennung.' }, 400)
            return json(await readVideoChat(auth.client, auth.user.id, chatId))
        }
        const offset = Number(request.nextUrl.searchParams.get('offset') || 0)
        if (!videoItemId || !UUID_PATTERN.test(videoItemId) || !Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) {
            return json({ error: 'Ungültige Anfrage.' }, 400)
        }
        return json(await listVideoChats(auth.client, auth.user.id, videoItemId, offset))
    } catch (error) { return failure(error) }
}

export async function POST(request: NextRequest) {
    const auth = await authenticateRequest(request)
    if (auth instanceof NextResponse) return auth
    let body
    try { body = await request.json() } catch { return json({ error: 'Ungültige Anfrage.' }, 400) }
    if (!body || typeof body !== 'object' || Array.isArray(body)
        || typeof body.chatId !== 'string' || !UUID_PATTERN.test(body.chatId)
        || typeof body.requestId !== 'string' || !UUID_PATTERN.test(body.requestId)
        || body.videoItemId !== undefined && (typeof body.videoItemId !== 'string' || !UUID_PATTERN.test(body.videoItemId))
        || body.message !== undefined && (typeof body.message !== 'string' || body.message.length > MAX_CHAT_PROMPT_LENGTH)
        || body.inputType !== undefined && !['video', 'description'].includes(body.inputType)
        || !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
        return json({ error: 'Ungültige Nachricht. Erlaubt sind höchstens 4000 Zeichen.' }, 400)
    }
    try { return json(await sendVideoChatMessage(auth.client, auth.user.id, body)) }
    catch (error) { return failure(error) }
}
