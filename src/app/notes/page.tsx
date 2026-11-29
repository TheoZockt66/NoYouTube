'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Alert, Button, Container, Group, Loader, Stack, Text, TextInput, Title } from '@mantine/core'
import { ExternalLink, Play, Search, StickyNote } from 'lucide-react'
import { useAuth } from '@/components/AuthProvider'
import { usePlayback } from '@/components/PlaybackProvider'
import { loadNotes, videoFromNote } from '@/lib/notes'
import type { VideoNote } from '@/lib/supabase'

export default function NotesPage() {
    const router = useRouter()
    const { user, loading: authLoading } = useAuth()
    const { play, openNotes } = usePlayback()
    const [notes, setNotes] = useState<VideoNote[]>([])
    const [search, setSearch] = useState('')
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')

    useEffect(() => {
        if (!authLoading && !user) router.replace('/login')
    }, [authLoading, user, router])

    useEffect(() => {
        if (!user) return
        let cancelled = false
        const load = async () => {
            try {
                const data = await loadNotes(user.id)
                if (cancelled) return
                setNotes(data)
                setError('')
            } catch {
                if (!cancelled) setError('Deine Notizen konnten nicht geladen werden. Bitte prüfe die Verbindung und versuche es erneut.')
            } finally { if (!cancelled) setLoading(false) }
        }
        void load()
        window.addEventListener('noyoutube:notes-updated', load)
        return () => { cancelled = true
            window.removeEventListener('noyoutube:notes-updated', load) }
    }, [user])

    if (authLoading) return <Container py="xl"><Loader color="gray" /></Container>
    if (!user) return null
    const term = search.trim().toLocaleLowerCase('de-DE')
    const visible = notes.filter(note => `${note.note} ${note.video_title} ${note.channel_title || ''}`.toLocaleLowerCase('de-DE').includes(term))

    return <Container size="md" px="md" py="lg"><Stack gap="lg">
        <div><Title order={1} fz={28}>Deine Notizen</Title>
            <Text size="sm" c="dimmed">Deine Gedanken und die dazugehörigen Videos an einem Ort.</Text></div>
        <TextInput label="Notizen durchsuchen" placeholder="Notiz, Videotitel oder Kanal" leftSection={<Search size={16} />}
            value={search} onChange={event => setSearch(event.currentTarget.value)} />
        {error && <Alert color="red" role="alert">{error}<Button color="red" size="xs" variant="subtle"
            onClick={() => window.dispatchEvent(new Event('noyoutube:notes-updated'))}>Erneut versuchen</Button></Alert>}
        {loading ? <Loader color="gray" /> : visible.length === 0 && !error ? <div className="empty-state">
            <StickyNote size={28} /><div className="empty-state__title">{term ? 'Keine passenden Notizen' : 'Noch keine Notizen'}</div>
            <p className="empty-state__description">Öffne die Notizen an einem Video oder schreibe während der Wiedergabe eine Notiz.</p>
        </div> : <Stack gap="md">{visible.map(note => <article className="note-card" key={note.id}>
            <button className="note-card__video" onClick={() => play(videoFromNote(note))} aria-label={`${note.video_title} abspielen`}>
                <Text fw={600}>{note.video_title}</Text>
                <Text size="sm" c="dimmed">{note.channel_title}</Text>
            </button>
            <Text className="note-content">{note.note}</Text>
            <Text size="xs" c="dimmed">Bearbeitet am {new Date(note.updated_at).toLocaleString('de-DE')}</Text>
            <Group gap="xs" wrap="wrap">
                <Button size="xs" variant="light" color="gray" leftSection={<Play size={14} />} onClick={() => play(videoFromNote(note))}>Video abspielen</Button>
                <Button size="xs" variant="subtle" color="gray" onClick={() => openNotes(videoFromNote(note))}>Notizen bearbeiten</Button>
                <Button size="xs" variant="subtle" color="gray" component="a" href={`https://www.youtube.com/watch?v=${note.video_id}`}
                    target="_blank" rel="noopener" leftSection={<ExternalLink size={14} />}>Auf YouTube öffnen</Button>
            </Group>
        </article>)}</Stack>}
    </Stack></Container>
}
