export const DEFAULT_VIDEO_PROMPT = 'Fasse die wichtigsten Thesen dieses Videos zusammen und nenne die zugehörigen Quellen.'
export const MAX_CHAT_PROMPT_LENGTH = 4000

export type ChatInputType = 'video' | 'description'
export interface ChatSource {
    title: string
    url: string
    kind: ChatInputType
}
export interface VideoChat {
    id: string
    video_id: string
    video_title: string
    title: string
    input_type: ChatInputType
    initial_prompt: string
    version: number
    created_at: string
    updated_at: string
}
export interface VideoChatMessage {
    id: string
    chat_id: string
    request_id: string
    sequence: number
    role: 'user' | 'assistant'
    content: string
    sources: ChatSource[]
    created_at: string
}
export interface VideoChatDetail { chat: VideoChat, messages: VideoChatMessage[] }
export interface VideoChatContext extends VideoChat {
    user_id: string
    video_item_id: string | null
    video_description: string
    video_duration: string | null
    channel_title: string | null
}
export interface ChatProviderPart { text: string, thoughtSignature?: string }
export interface StoredChatMessage extends VideoChatMessage { provider_parts: ChatProviderPart[] | null }

export function videoChatUrl(videoId: string) {
    return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`
}

export function descriptionSources(description: string): ChatSource[] {
    const sources = new Map<string, ChatSource>()
    for (const match of description.matchAll(/https?:\/\/[^\s<>"']+/gu)) {
        try {
            const url = new URL(match[0].replace(/[.,;:!?\])}]+$/u, ''))
            if (url.username || url.password || url.href.length > 2048) continue
            sources.set(url.href, { title: url.hostname, url: url.href, kind: 'description' })
        } catch { /* Ignore incomplete links in video descriptions. */ }
        if (sources.size === 20) break
    }
    return [...sources.values()]
}

export function formatChatMessage(message: Pick<VideoChatMessage, 'content' | 'sources'>) {
    return message.content.trim() + (message.sources.length ? '\n\nQuellen\n' + message.sources.map((source, index) =>
        `${index + 1}. ${source.title}${source.kind === 'description' ? ' (Videobeschreibung)' : ''}\n${source.url}`).join('\n\n') : '')
}

export function formatVideoChat(videoTitle: string, messages: VideoChatMessage[]) {
    return `${videoTitle}\n\n` + messages.map(message =>
        `${message.role === 'user' ? 'Du' : 'KI'}\n${formatChatMessage(message)}`).join('\n\n')
}

export function prepareChatReply(text: string, chat: Pick<VideoChatContext, 'video_id' | 'video_title' | 'video_description' | 'video_duration' | 'input_type'>) {
    const base = videoChatUrl(chat.video_id)
    const sources: ChatSource[] = [{ title: chat.video_title, url: base, kind: chat.input_type }]
    const links = descriptionSources(chat.video_description)
    const duration = chat.video_duration?.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/u)
    const durationSeconds = duration ? Number(duration[1] || 0) * 3600 + Number(duration[2] || 0) * 60 + Number(duration[3] || 0) : null
    const reference = (source: ChatSource) => {
        const found = sources.findIndex(existing => existing.url === source.url)
        if (found >= 0) return `[${found + 1}]`
        if (sources.length >= 30) return ''
        sources.push(source)
        return `[${sources.length}]`
    }
    const content = text.replace(/\[Q(\d+)\]|\[V\s*(\d{1,2}:\d{2}(?::\d{2})?)\]/gu, (_match, linkIndex: string, time: string) => {
        if (linkIndex) return links[Number(linkIndex) - 1] ? reference(links[Number(linkIndex) - 1]) : '[Quelle nicht belegt]'
        const parts = time.split(':').map(Number)
        const seconds = parts.reduce((total, part) => total * 60 + part, 0)
        if (chat.input_type !== 'video' || parts.slice(1).some(part => part >= 60) || durationSeconds !== null && seconds > durationSeconds) {
            return '[Zeitpunkt nicht belegt]'
        }
        return reference({ title: `${chat.video_title} ab ${time}`, url: `${base}&t=${seconds}`, kind: 'video' })
    }).trim()
    return { content, sources }
}
