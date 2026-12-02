'use client'

import { useEffect, useRef, useState } from 'react'
import { Alert, Badge, Button, Group, Loader, Modal, Select, Stack, Text, Textarea } from '@mantine/core'
import { Check, Copy, Plus, Send, Sparkles } from 'lucide-react'
import { useAuth } from './AuthProvider'
import type { VideoItem } from '@/lib/supabase'
import { DEFAULT_VIDEO_PROMPT, MAX_CHAT_PROMPT_LENGTH, formatChatMessage, formatVideoChat, type ChatInputType,
    type VideoChat, type VideoChatDetail, type VideoChatMessage } from '@/lib/video-chat'

interface VideoChatModalProps { opened: boolean, onClose: () => void, video: VideoItem, accessToken?: string }
type DraftReply = Pick<VideoChatMessage, 'content' | 'sources'>

class ChatRequestError extends Error {
    constructor(message: string, public data: { chat?: VideoChat, draftReply?: DraftReply }) { super(message) }
}

async function requestChat<T>(token: string | undefined, parameters: URLSearchParams | Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    if (!token) throw new ChatRequestError('Bitte melde dich erneut an.', {})
    const get = parameters instanceof URLSearchParams
    const response = await fetch('/api/video-chats' + (get ? `?${parameters}` : ''), {
        method: get ? 'GET' : 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        ...(get ? {} : { body: JSON.stringify(parameters) }), signal,
    })
    const data = await response.json().catch(() => null)
    if (!response.ok || !data) throw new ChatRequestError(data?.error || 'Der Chat konnte nicht geladen werden.', data || {})
    return data as T
}

const primaryStyles = { root: { backgroundColor: 'var(--app-fg)', color: 'var(--app-bg)' } }
const fieldStyles = { input: { backgroundColor: 'var(--subtle-bg)', borderColor: 'var(--border-color)', color: 'var(--app-fg)' },
    dropdown: { backgroundColor: 'var(--card-bg)', color: 'var(--app-fg)', borderColor: 'var(--border-color)' } }

export function VideoChatModal({ opened, onClose, video, accessToken }: VideoChatModalProps) {
    return <Modal opened={opened} onClose={onClose} size="xl"
        title={<Group gap="xs"><Sparkles size={18} /><Text fw={600}>KI Analyse</Text></Group>}
        closeButtonProps={{ 'aria-label': 'Schließen', size: 44, style: { color: 'var(--text-muted)' } }}
        classNames={{ inner: 'subscription-dialog__inner', content: 'subscription-dialog', header: 'subscription-dialog__header', body: 'subscription-dialog__body' }}>
        {opened && <VideoChatFlow key={video.video_id} video={video} accessToken={accessToken} />}
    </Modal>
}

function VideoChatFlow({ video, accessToken }: { video: VideoItem, accessToken?: string }) {
    const { session } = useAuth()
    const token = accessToken || session?.access_token
    const [chats, setChats] = useState<VideoChat[]>([])
    const [nextOffset, setNextOffset] = useState<number | null>(null)
    const [activeId, setActiveId] = useState<string | null>(null)
    const [details, setDetails] = useState<Record<string, VideoChatDetail>>({})
    const [drafts, setDrafts] = useState<Record<string, string>>({})
    const [inputType, setInputType] = useState<ChatInputType>('video')
    const [loading, setLoading] = useState(true)
    const [loaded, setLoaded] = useState(false)
    const [loadingMore, setLoadingMore] = useState(false)
    const [sending, setSending] = useState(false)
    const [pendingText, setPendingText] = useState('')
    const [error, setError] = useState('')
    const [reload, setReload] = useState(0)
    const [unsavedReply, setUnsavedReply] = useState<DraftReply | null>(null)
    const [copied, setCopied] = useState<string | null>(null)
    const request = useRef<{ key: string, chatId: string, requestId: string } | null>(null)
    const sendPending = useRef(false)
    const log = useRef<HTMLDivElement | null>(null)
    const copyTimer = useRef<number | null>(null)
    const chat = activeId ? details[activeId]?.chat || chats.find(item => item.id === activeId) : undefined
    const messages = activeId ? details[activeId]?.messages || [] : []
    const draftKey = activeId || 'new'
    const draft = drafts[draftKey] ?? (chat?.version === 0 ? chat.initial_prompt : '') ?? ''
    const existing = !!chat?.version
    const detailLoading = !!activeId && !details[activeId] && !error

    useEffect(() => {
        const controller = new AbortController()
        void requestChat<{ chats: VideoChat[], nextOffset: number | null }>(token, new URLSearchParams({ videoItemId: video.id }), controller.signal)
            .then(data => {
                if (controller.signal.aborted) return
                setChats(data.chats)
                setNextOffset(data.nextOffset)
                setActiveId(previous => data.chats.some(item => item.id === previous) ? previous : data.chats[0]?.id || null)
                setLoaded(true)
            }).catch(error => { if (!controller.signal.aborted) setError(error.message || 'Die Chats konnten nicht geladen werden.') })
            .finally(() => { if (!controller.signal.aborted) setLoading(false) })
        return () => controller.abort()
    }, [token, video.id, reload])

    useEffect(() => {
        if (!activeId || details[activeId]) return
        const controller = new AbortController()
        void requestChat<VideoChatDetail>(token, new URLSearchParams({ chatId: activeId }), controller.signal)
            .then(data => { if (!controller.signal.aborted) setDetails(previous => ({ ...previous, [data.chat.id]: data })) })
            .catch(error => { if (!controller.signal.aborted) setError(error.message || 'Der Verlauf konnte nicht geladen werden.') })
        return () => controller.abort()
    }, [activeId, token, details, reload])

    useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }) }, [activeId, messages.length, sending])
    useEffect(() => () => { if (copyTimer.current !== null) window.clearTimeout(copyTimer.current) }, [])

    function selectChat(id: string | null) {
        setActiveId(id === 'new' ? null : id)
        setError('')
        setUnsavedReply(null)
        setCopied(null)
    }

    async function moreChats() {
        if (nextOffset === null || loadingMore) return
        setLoadingMore(true)
        try {
            const data = await requestChat<{ chats: VideoChat[], nextOffset: number | null }>(token,
                new URLSearchParams({ videoItemId: video.id, offset: String(nextOffset) }))
            setChats(previous => [...previous, ...data.chats.filter(item => !previous.some(chat => chat.id === item.id))])
            setNextOffset(data.nextOffset)
        } catch (error) { setError(error instanceof Error ? error.message : 'Weitere Chats konnten nicht geladen werden.') }
        finally { setLoadingMore(false) }
    }

    async function copy(text: string, id: string) {
        try {
            await navigator.clipboard.writeText(text)
            setCopied(id)
            if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
            copyTimer.current = window.setTimeout(() => setCopied(current => current === id ? null : current), 2000)
        } catch { setError('Der Text konnte nicht automatisch kopiert werden. Du kannst ihn direkt in der Antwort markieren und kopieren.') }
    }

    function rememberChat(saved: VideoChat) { setChats(previous => [saved, ...previous.filter(item => item.id !== saved.id)]) }

    async function send() {
        if (sendPending.current || !loaded || detailLoading || existing && !draft.trim()) return
        sendPending.current = true
        setSending(true)
        setError('')
        setUnsavedReply(null)
        const message = draft.trim() || DEFAULT_VIDEO_PROMPT
        const key = `${activeId || 'new'}:${inputType}:${message}`
        if (request.current?.key !== key) request.current = { key, chatId: activeId || crypto.randomUUID(), requestId: crypto.randomUUID() }
        const pending = request.current
        setPendingText(message)
        try {
            const data = await requestChat<VideoChatDetail>(token, {
                chatId: pending.chatId, requestId: pending.requestId, message,
                ...(activeId ? {} : { videoItemId: video.id, inputType }), expectedVersion: chat?.version || 0,
            })
            setDetails(previous => ({ ...previous, [data.chat.id]: data }))
            rememberChat(data.chat)
            setDrafts(previous => ({ ...previous, [draftKey]: '', [data.chat.id]: '' }))
            setActiveId(data.chat.id)
            request.current = null
        } catch (error) {
            setError(error instanceof Error ? error.message : 'Die Nachricht konnte nicht gesendet werden.')
            if (error instanceof ChatRequestError) {
                const retained = error.data.chat
                if (retained) {
                    rememberChat(retained)
                    setDetails(previous => ({ ...previous, [retained.id]: previous[retained.id] || { chat: retained, messages: [] } }))
                    setDrafts(previous => ({ ...previous, [draftKey]: '', [retained.id]: draft || message }))
                    setActiveId(retained.id)
                    request.current = { ...pending, key: `${retained.id}:${inputType}:${message}` }
                }
                if (error.data.draftReply) setUnsavedReply(error.data.draftReply)
            }
        } finally { sendPending.current = false
            setSending(false)
            setPendingText('') }
    }

    function renderAnswer(message: DraftReply, id: string, label: string) {
        return <article className="video-chat-message video-chat-message--assistant" key={id}>
            <Group justify="space-between" gap="xs" mb="xs"><Text size="xs" fw={600}>{label}</Text>
                <Button size="xs" variant="subtle" color="gray" aria-label={`${label} kopieren`} style={{ minHeight: 44 }}
                    leftSection={copied === id ? <Check size={14} /> : <Copy size={14} />}
                    onClick={() => { void copy(formatChatMessage(message), id) }}>{copied === id ? 'Kopiert' : 'Kopieren'}</Button></Group>
            <div className="video-chat-answer">{message.content}</div>
            {message.sources.length > 0 && <details className="video-chat-sources"><summary>Quellen ({message.sources.length})</summary>
                <ol>{message.sources.map((source, index) => <li key={`${source.url}:${index}`}>
                    <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a>
                    <Text size="xs" c="dimmed">{source.kind === 'video' ? 'Video' : 'Titel oder Videobeschreibung'}</Text>
                </li>)}</ol></details>}
        </article>
    }

    return <Stack gap="md" className="video-chat-flow">
        <div className="summary-video-header"><Text fw={600} size="sm">{video.title}</Text><Text size="xs" c="dimmed">{video.channel_title}</Text></div>
        <Group align="flex-end" gap="xs" wrap="nowrap" className="video-chat-picker">
            <Select label="Chats zu diesem Video" placeholder="Neuer Chat" value={activeId || 'new'}
                data={[{ value: 'new', label: 'Neuer Chat' }, ...chats.map(item => ({ value: item.id,
                    label: `${item.title} (${new Date(item.updated_at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })})` }))]}
                onChange={selectChat} allowDeselect={false} disabled={loading || sending} styles={fieldStyles} style={{ flex: 1, minWidth: 0 }} />
            <Button variant="default" color="gray" leftSection={<Plus size={16} />} disabled={loading || sending || !activeId}
                onClick={() => selectChat(null)}>Neuer Chat</Button>
        </Group>
        {nextOffset !== null && <Button variant="subtle" size="xs" color="gray" loading={loadingMore} disabled={sending}
            onClick={() => { void moreChats() }}>Weitere Chats laden</Button>}
        {(loading || detailLoading) && <Group role="status"><Loader size="sm" /><Text size="sm">Chats werden geladen.</Text></Group>}
        {chat && <Badge variant="light" color="gray" style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
            {chat.input_type === 'video' ? 'Videoanalyse' : 'Titel und Beschreibung'}</Badge>}
        {error && <Alert color="red" role="alert"><Text size="sm">{error}</Text>
            <Button variant="subtle" color="gray" size="xs" disabled={sending} onClick={() => {
                setError('')
                setLoading(true)
                setDetails({})
                setReload(value => value + 1)
            }}>Chats erneut laden</Button></Alert>}
        {(messages.length > 0 || sending || unsavedReply) && <div className="video-chat-log" ref={log} role="log" aria-label="Chatverlauf" aria-live="polite" aria-busy={sending}>
            {messages.map(message => message.role === 'user'
                ? <article className="video-chat-message video-chat-message--user" key={message.id}><Text size="xs" fw={600} mb="xs">Du</Text>
                    <div className="video-chat-answer">{message.content}</div></article>
                : renderAnswer(message, message.id, `Antwort ${Math.floor(message.sequence / 2) + 1}`))}
            {sending && <><article className="video-chat-message video-chat-message--user"><Text size="xs" fw={600} mb="xs">Du</Text>
                <div className="video-chat-answer">{pendingText}</div></article>
                <Group p="sm" role="status"><Loader size="sm" /><Text size="sm">Antwort wird erstellt.</Text></Group></>}
            {unsavedReply && renderAnswer(unsavedReply, 'unsaved', 'Nicht gespeicherte Antwort')}
        </div>}
        {messages.length > 0 && <Button size="xs" variant="subtle" color="gray" leftSection={<Copy size={14} />}
            onClick={() => { void copy(formatVideoChat(video.title, messages), 'chat') }}>{copied === 'chat' ? 'Chat kopiert' : 'Chat kopieren'}</Button>}
        {!activeId && <Select label="Datenbasis" value={inputType} onChange={value => { if (value) setInputType(value as ChatInputType) }}
            disabled={sending || !loaded} allowDeselect={false} styles={fieldStyles}
            data={[{ value: 'video', label: 'Video' }, { value: 'description', label: 'Titel und Beschreibung' }]} />}
        <Stack gap="xs" className="video-chat-composer">
            <Textarea label={existing ? 'Folgenachricht' : 'Eigener Prompt (optional)'}
                placeholder={existing ? 'Was möchtest du genauer wissen?' : 'Fasse die Thesen zu Nvidia zusammen und gib die Quellen an.'}
                description={existing ? undefined : 'Leer lassen für eine allgemeine Analyse.'}
                value={draft} maxLength={MAX_CHAT_PROMPT_LENGTH} minRows={2} maxRows={6} autosize disabled={loading || sending || detailLoading || !loaded}
                styles={fieldStyles} onChange={event => { const value = event.currentTarget.value
                    setDrafts(previous => ({ ...previous, [draftKey]: value })) }}
                onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    void send()
                } }} />
            <Group justify="space-between" gap="sm"><Text size="xs" c="dimmed">{draft.length} / {MAX_CHAT_PROMPT_LENGTH}</Text>
                <Button leftSection={<Send size={16} />} loading={sending} disabled={!loaded || loading || detailLoading || existing && !draft.trim()}
                    styles={primaryStyles} onClick={() => { void send() }}>{existing ? 'Nachricht senden' : 'Analyse starten'}</Button></Group>
        </Stack>
        {copied && <Text size="xs" c="dimmed" role="status">Text mit Quellen kopiert.</Text>}
    </Stack>
}
