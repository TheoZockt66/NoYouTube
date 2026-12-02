import type { SupabaseClient } from '@supabase/supabase-js'
import { DEFAULT_VIDEO_PROMPT, MAX_CHAT_PROMPT_LENGTH, type ChatSource, type StoredChatMessage, type VideoChat, type VideoChatContext, type VideoChatDetail, type VideoChatMessage } from './video-chat'
import { geminiChatConfiguration, generateVideoChatReply } from './gemini-video-chat'

export const CHAT_COLUMNS = 'id, video_id, video_title, title, input_type, initial_prompt, version, created_at, updated_at'
export const UUID_PATTERN = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/iu

export class VideoChatError extends Error {
    constructor(message: string, public status = 503, public extra: Record<string, unknown> = {}) { super(message) }
}

function databaseError(error: { code?: string } | null) {
    if (error && ['42P01', 'PGRST202', 'PGRST205', '42703'].includes(error.code || '')) {
        return new VideoChatError('Für KI Chats fehlt noch das Datenbankupdate. Bitte führe das vorbereitete SQL Skript aus.')
    }
    return new VideoChatError('Deine Chats konnten nicht gespeichert oder geladen werden. Bitte versuche es erneut.')
}

export function publicChat(chat: VideoChatContext | VideoChat): VideoChat {
    const { id, video_id, video_title, title, input_type, initial_prompt, version, created_at, updated_at } = chat
    return { id, video_id, video_title, title, input_type, initial_prompt, version, created_at, updated_at }
}

export function publicChatMessage(message: StoredChatMessage): VideoChatMessage {
    const { id, chat_id, request_id, sequence, role, content, created_at } = message
    const sources: ChatSource[] = (Array.isArray(message.sources) ? message.sources : []).filter(source => {
        try {
            const url = new URL(source.url)
            return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
                && typeof source.title === 'string' && ['video', 'description'].includes(source.kind)
        } catch { return false }
    })
    return { id, chat_id, request_id, sequence, role, content, sources, created_at }
}

async function ownedVideo(client: SupabaseClient, userId: string, id: string) {
    const { data, error } = await client.from('video_items').select('id, video_id, title, description, duration, channel_title')
        .eq('user_id', userId).eq('id', id).maybeSingle()
    if (error) throw databaseError(error)
    if (!data) throw new VideoChatError('Dieses Video wurde nicht gefunden.', 404)
    return data
}

export async function ownedChat(client: SupabaseClient, userId: string, id: string) {
    const { data, error } = await client.from('video_chats').select('*').eq('user_id', userId).eq('id', id).maybeSingle()
    if (error) throw databaseError(error)
    return data as VideoChatContext | null
}

export async function loadChatMessages(client: SupabaseClient, userId: string, chatId: string) {
    const messages: StoredChatMessage[] = []
    for (let offset = 0; ; offset += 500) {
        const { data, error } = await client.from('video_chat_messages').select('*').eq('user_id', userId).eq('chat_id', chatId)
            .order('sequence').range(offset, offset + 499)
        if (error) throw databaseError(error)
        messages.push(...data as StoredChatMessage[])
        if (data.length < 500) return messages
    }
}

export async function readVideoChat(client: SupabaseClient, userId: string, chatId: string): Promise<VideoChatDetail> {
    const chat = await ownedChat(client, userId, chatId)
    if (!chat) throw new VideoChatError('Dieser Chat wurde nicht gefunden.', 404)
    return { chat: publicChat(chat), messages: (await loadChatMessages(client, userId, chatId)).map(publicChatMessage) }
}

export async function listVideoChats(client: SupabaseClient, userId: string, videoItemId: string, offset: number) {
    const video = await ownedVideo(client, userId, videoItemId)
    const { data, error } = await client.from('video_chats').select(CHAT_COLUMNS).eq('user_id', userId).eq('video_id', video.video_id)
        .order('updated_at', { ascending: false }).order('id').range(offset, offset + 50)
    if (error) throw databaseError(error)
    return { chats: (data.slice(0, 50) as VideoChat[]).map(publicChat), nextOffset: data.length > 50 ? offset + 50 : null }
}

export interface SendVideoChatInput {
    chatId: string
    requestId: string
    videoItemId?: string
    message?: string
    inputType?: 'video' | 'description'
    expectedVersion: number
}

export async function sendVideoChatMessage(client: SupabaseClient, userId: string, input: SendVideoChatInput): Promise<VideoChatDetail> {
    let chat = await ownedChat(client, userId, input.chatId)
    if (chat && input.videoItemId) {
        const video = await ownedVideo(client, userId, input.videoItemId)
        if (chat.video_id !== video.video_id) throw new VideoChatError('Dieser Chat gehört zu einem anderen Video.', 409)
    }
    let prompt = input.message?.trim() || (chat?.version === 0 ? chat.initial_prompt : '') || DEFAULT_VIDEO_PROMPT
    if (!chat) {
        if (!input.videoItemId) throw new VideoChatError('Dieser Chat wurde nicht gefunden.', 404)
        if (input.expectedVersion !== 0) throw new VideoChatError('Ein neuer Chat muss ohne vorherigen Verlauf beginnen.', 400)
        const video = await ownedVideo(client, userId, input.videoItemId)
        geminiChatConfiguration()
        const created = await client.from('video_chats').insert({
            id: input.chatId, user_id: userId, video_item_id: video.id, video_id: video.video_id, video_title: video.title,
            video_description: video.description || '', video_duration: video.duration, channel_title: video.channel_title,
            title: prompt.replace(/\s+/gu, ' ').slice(0, 80), input_type: input.inputType || 'video', initial_prompt: prompt,
        }).select('*').single()
        if (created.error) {
            if (created.error.code !== '23505') throw databaseError(created.error)
            chat = await ownedChat(client, userId, input.chatId)
            if (!chat) throw new VideoChatError('Dieser Chat ist nicht verfügbar.', 404)
        } else chat = created.data as VideoChatContext
        if (chat.video_id !== video.video_id) throw new VideoChatError('Dieser Chat gehört zu einem anderen Video.', 409)
    }
    if (chat.version > 0 && !input.message?.trim()) throw new VideoChatError('Schreibe eine Folgenachricht.', 400)
    prompt = input.message?.trim() || chat.initial_prompt || DEFAULT_VIDEO_PROMPT
    if (prompt.length > MAX_CHAT_PROMPT_LENGTH) throw new VideoChatError('Deine Nachricht darf höchstens 4000 Zeichen enthalten.', 400)
    const history = await loadChatMessages(client, userId, chat.id)
    if (history.length !== chat.version * 2 || history.some((message, index) => message.sequence !== index || message.role !== (index % 2 ? 'assistant' : 'user'))) {
        throw new VideoChatError('Der Chat wurde inzwischen geändert. Bitte lade ihn erneut.', 409)
    }
    const completed = history.filter(message => message.request_id === input.requestId)
    if (completed.some(message => message.role === 'assistant')) {
        if (completed.find(message => message.role === 'user')?.content !== prompt) {
            throw new VideoChatError('Diese Nachricht wurde bereits mit einem anderen Text gespeichert. Bitte sende sie erneut.', 409)
        }
        return { chat: publicChat(chat), messages: history.map(publicChatMessage) }
    }
    if (input.expectedVersion !== chat.version) throw new VideoChatError('Der Chat wurde inzwischen geändert. Bitte lade ihn erneut.', 409)
    let reply: Awaited<ReturnType<typeof generateVideoChatReply>>
    try { reply = await generateVideoChatReply(chat, history, prompt) }
    catch (error) {
        if (error instanceof Error && 'status' in error) {
            throw new VideoChatError(error.message, Number(error.status), { chat: publicChat(chat) })
        }
        throw error
    }
    const saved = await client.rpc('append_video_chat_turn', {
        p_chat_id: chat.id, p_request_id: input.requestId, p_expected_version: input.expectedVersion,
        p_user_content: prompt, p_assistant_content: reply.content, p_sources: reply.sources,
        p_provider_parts: reply.providerParts, p_model_version: reply.model,
    })
    if (saved.error) {
        if (saved.error.code === '40001' || saved.error.code === '23505') {
            throw new VideoChatError('Der Chat wurde inzwischen geändert. Bitte lade ihn erneut.', 409)
        }
        throw new VideoChatError('Die Antwort wurde erstellt, konnte aber nicht gespeichert werden. Du kannst sie kopieren und es später erneut versuchen.', 503,
            { chat: publicChat(chat), draftReply: { content: reply.content, sources: reply.sources } })
    }
    return readVideoChat(client, userId, chat.id)
}
