'use client'

import { useEffect, useState } from 'react'
import { Alert, Button, Group, Loader, Stack, Text, Textarea } from '@mantine/core'
import { Plus, Save } from 'lucide-react'
import Link from 'next/link'
import { useAuth } from './AuthProvider'
import { loadNotes, saveVideoNote } from '@/lib/notes'
import type { VideoItem, VideoNote } from '@/lib/supabase'

export function VideoNotesPanel({ video, onOpenAll }: { video: VideoItem, onOpenAll?: () => void }) {
    const { user } = useAuth()
    const [notes, setNotes] = useState<VideoNote[]>([])
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const [message, setMessage] = useState('')
    const [editing, setEditing] = useState<VideoNote | null | undefined>(undefined)
    const [draft, setDraft] = useState('')

    useEffect(() => {
        if (!user) return
        let cancelled = false
        let request = 0
        const load = () => {
            const version = ++request
            void loadNotes(user.id, video.video_id).then(data => {
                if (!cancelled && version === request) setNotes(data)
            }).catch(() => {
                if (!cancelled && version === request) setError('Deine Notizen konnten nicht geladen werden. Bitte öffne die Notizen erneut.')
            }).finally(() => { if (!cancelled && version === request) setLoading(false) })
        }
        load()
        window.addEventListener('noyoutube:notes-updated', load)
        return () => { cancelled = true
            window.removeEventListener('noyoutube:notes-updated', load) }
    }, [user, video.video_id])

    async function save() {
        if (!user) return
        setSaving(true)
        setError('')
        setMessage('')
        try {
            const note = await saveVideoNote(user.id, video, draft, editing?.id)
            setNotes(previous => [note, ...previous.filter(item => item.id !== note.id)])
            setEditing(undefined)
            setDraft('')
            setMessage('Notiz gespeichert.')
            window.dispatchEvent(new Event('noyoutube:notes-updated'))
        } catch {
            setError('Die Notiz konnte nicht gespeichert werden. Dein Text bleibt hier erhalten.')
        } finally { setSaving(false) }
    }

    const showEditor = editing !== undefined || (!loading && notes.length === 0 && !error)
    return <Stack gap="sm" className="video-notes-panel">
        <Group justify="space-between">
            <Text fw={600} size="sm">Deine Notizen zum Video</Text>
            <Button variant="subtle" color="gray" size="xs" component={Link} href="/notes" onClick={onOpenAll}>Alle Notizen</Button>
        </Group>
        {loading && <Loader size="sm" aria-label="Notizen werden geladen" />}
        {error && <Alert color="red" role="alert">{error}</Alert>}
        <div className="video-notes-list">
            {notes.map(note => <article key={note.id} className="video-note-entry">
                <Text size="sm" className="note-content">{note.note}</Text>
                <Group justify="space-between" mt="xs">
                    <Text size="xs" c="dimmed">{new Date(note.updated_at).toLocaleString('de-DE')}</Text>
                    <Button size="xs" color="gray" variant="subtle" disabled={saving} onClick={() => {
                        setEditing(note)
                        setDraft(note.note)
                        setMessage('')
                    }}>Bearbeiten</Button>
                </Group>
            </article>)}
        </div>
        {!loading && notes.length > 0 && !showEditor && <Button variant="light" color="gray" size="xs" leftSection={<Plus size={14} />}
            onClick={() => { setEditing(null)
                setDraft('')
                setMessage('') }}>Neue Notiz</Button>}
        {showEditor && <Stack gap="xs">
            <Textarea label={editing ? 'Notiz bearbeiten' : 'Neue Notiz'} placeholder="Was möchtest du zu diesem Video festhalten?"
                value={draft} onChange={event => setDraft(event.currentTarget.value)} minRows={3} autosize maxRows={8} disabled={loading || saving} />
            <Group justify="space-between">
                <Text size="xs" c="dimmed">{saving ? 'Speichert' : 'Dein Text wird mit dem Video verknüpft.'}</Text>
                <Group gap="xs">
                    {notes.length > 0 && <Button size="xs" variant="subtle" color="gray" disabled={saving}
                        onClick={() => { setEditing(undefined)
                            setDraft('') }}>Abbrechen</Button>}
                    <Button size="xs" leftSection={<Save size={14} />} loading={saving} disabled={loading || !draft.trim()} onClick={save}>Speichern</Button>
                </Group>
            </Group>
        </Stack>}
        {message && <Text size="sm" c="green" role="status">{message}</Text>}
    </Stack>
}
