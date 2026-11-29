'use client'

import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Alert, Badge, Button, Container, Group, Loader, Stack, Text, TextInput, Title } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { Bookmark, CalendarDays, LayoutGrid, Plus, RefreshCw, Search, X } from 'lucide-react'
import { useAuth } from '@/components/AuthProvider'
import { usePlayback } from '@/components/PlaybackProvider'
import { useUsageLimit } from '@/components/UsageLimitProvider'
import { supabase, type Category, type VideoItem } from '@/lib/supabase'
import { VideoCard } from '@/components/VideoCard'
import { AnimatedTabs } from '@/components/AnimatedTabs'
import { notifications } from '@mantine/notifications'
import { useSync } from '@/components/SyncProvider'
import { PullToRefresh } from '@/components/PullToRefresh'
import { watchedState } from '@/lib/video-state'

function suggestionSeed() {
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
}

export default function FeedPage() {
    return <Suspense fallback={<Container py="xl"><Loader /></Container>}><Feed /></Suspense>
}

function Feed() {
    const router = useRouter()
    const params = useSearchParams()
    const { user, loading: authLoading, session } = useAuth()
    const { play } = usePlayback()
    const { blocked, record } = useUsageLimit()
    const { syncing, error: syncError, lastUpdated, refresh } = useSync()
    const token = session?.access_token
    const activeCategory = params.get('category') || 'all'
    const watchLater = params.get('view') === 'later'
    const [categories, setCategories] = useState<Category[]>([])
    const [videos, setVideos] = useState<VideoItem[]>([])
    const [filter, setFilter] = useState('all')
    const [searchInput, setSearchInput] = useState('')
    const [search] = useDebouncedValue(searchInput.trim(), 300)
    const [page, setPage] = useState(1)
    const [hasMore, setHasMore] = useState(false)
    const [total, setTotal] = useState(0)
    const [loading, setLoading] = useState(true)
    const [sort, setSort] = useState<'newest' | 'random'>('newest')
    const [seed, setSeed] = useState('initial')
    const [error, setError] = useState('')
    const [revision, setRevision] = useState(0)
    const [viewMode, setViewMode] = useState<'date' | 'grid'>('date')
    const request = useRef<AbortController | null>(null)

    useEffect(() => {
        if (!authLoading && !user) router.replace('/login')
    }, [authLoading, user, router])

    useEffect(() => {
        if (!user) return
        let cancelled = false
        supabase.from('categories').select('*').eq('user_id', user.id).order('position')
            .then(({ data, error }) => {
                if (cancelled) return
                if (error) setError('Die Kategorien konnten nicht geladen werden.')
                else setCategories(data || [])
            })
        return () => { cancelled = true }
    }, [user])

    const loadFeed = useCallback(async (nextPage = 1, append = false) => {
        if (!token || !user) return
        request.current?.abort()
        const controller = new AbortController()
        request.current = controller
        setLoading(true)
        setError('')
        if (!append) setVideos([])
        const query = new URLSearchParams({ page: String(nextPage), limit: '20', filter })
        query.set('sort', sort)
        if (sort === 'random') query.set('seed', seed)
        if (activeCategory !== 'all') query.set('categoryId', activeCategory)
        if (watchLater) query.set('bookmarked', 'true')
        if (search) query.set('q', search)
        try {
            const response = await fetch(`/api/feed?${query}`, {
                headers: { Authorization: `Bearer ${token}` }, signal: controller.signal,
            })
            const data = await response.json()
            if (!response.ok) throw new Error(data.error || 'Der Feed konnte nicht geladen werden.')
            if (controller.signal.aborted) return
            setVideos(previous => append ? [...previous, ...data.videos.filter((video: VideoItem) =>
                !previous.some(existing => existing.video_id === video.video_id))] : data.videos)
            setHasMore(data.hasMore)
            setTotal(data.total)
            setPage(nextPage)
        } catch (error) {
            if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Der Feed konnte nicht geladen werden.')
        } finally {
            if (!controller.signal.aborted) setLoading(false)
        }
    }, [token, user, filter, activeCategory, search, watchLater, sort, seed])

    useEffect(() => {
        const timer = window.setTimeout(() => { void loadFeed() }, 0)
        return () => { window.clearTimeout(timer)
            request.current?.abort() }
    }, [loadFeed, revision])

    useEffect(() => {
        const updated = () => setRevision(previous => previous + 1)
        window.addEventListener('noyoutube:feed-updated', updated)
        return () => window.removeEventListener('noyoutube:feed-updated', updated)
    }, [])

    useEffect(() => {
        const watched = (event: Event) => {
            const { videoId, ...state } = (event as CustomEvent<{ videoId: string, watched: boolean, watched_at: string | null }>).detail
            setVideos(previous => previous.map(video => video.video_id === videoId ? { ...video, ...state } : video))
        }
        window.addEventListener('noyoutube:watched', watched)
        return () => window.removeEventListener('noyoutube:watched', watched)
    }, [])

    function updateLocation(category: string, later: boolean) {
        const query = new URLSearchParams()
        if (category !== 'all') query.set('category', category)
        if (later) query.set('view', 'later')
        router.replace(query.size ? `/?${query}` : '/', { scroll: false })
    }

    async function updateVideo(video: VideoItem, values: Partial<Pick<VideoItem, 'watched' | 'watched_at' | 'bookmarked' | 'hidden'>>) {
        if (!user) return
        const { error } = await supabase.from('video_items').update(values).eq('user_id', user.id).eq('video_id', video.video_id)
        if (error) {
            notifications.show({ color: 'red', message: 'Die Änderung konnte nicht gespeichert werden.' })
            return
        }
        const remove = values.hidden || (watchLater && values.bookmarked === false)
        setVideos(previous => remove ? previous.filter(item => item.video_id !== video.video_id)
            : previous.map(item => item.video_id === video.video_id ? { ...item, ...values } : item))
        if (remove) setTotal(previous => Math.max(0, previous - 1))
    }

    if (authLoading) return <Container py="xl"><Loader color="gray" /></Container>
    if (!user) return null

    const renderCard = (video: VideoItem) => <VideoCard key={video.video_id} video={video} onPlay={play}
        onToggleWatched={video => { void updateVideo(video, watchedState(!video.watched)) }}
        onToggleBookmark={video => { void updateVideo(video, { bookmarked: !video.bookmarked }) }}
        onHide={video => { void updateVideo(video, { hidden: true }) }} accessToken={token} />

    const groups = new Map<string, VideoItem[]>()
    videos.forEach(video => {
        const label = new Date(video.published_at).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
        groups.set(label, [...(groups.get(label) || []), video])
    })

    return <PullToRefresh onRefresh={refresh} refreshing={syncing} enabled={!blocked}>
        <Container size="md" px="md" py="lg"><Stack gap="lg">
        <Group justify="space-between">
            <div><Title order={1} fz={28}>No<span style={{ color: '#ff0000' }}>YouTube</span></Title>
                <Text size="sm" c="dimmed">Deine Kanäle. Dein Feed.</Text></div>
            <Button variant="subtle" color="gray" loading={syncing} onClick={() => { void refresh() }}
                leftSection={<RefreshCw size={14} />}>Aktualisieren</Button>
        </Group>
        <TextInput placeholder="Videos und Kanäle in deinen Abos suchen" aria-label="Abonnierte Videos durchsuchen"
            leftSection={<Search size={16} />} value={searchInput} maxLength={200}
            onChange={event => setSearchInput(event.currentTarget.value)}
            rightSection={searchInput ? <button className="video-card__action" aria-label="Suche löschen"
                onClick={() => setSearchInput('')}><X size={16} /></button> : undefined} />
        <AnimatedTabs tabs={[{ id: 'all', label: 'Alle Kategorien' }, ...categories.map(category => ({ id: category.id, label: category.name }))]}
            activeTab={activeCategory} onTabChange={category => updateLocation(category, watchLater)} />
        <Group justify="space-between" gap="sm">
            <AnimatedTabs tabs={[{ id: 'newest', label: 'Neueste' }, { id: 'random', label: 'Vorschläge' }]}
                activeTab={sort} onTabChange={value => {
                    if (value === 'random') setSeed(suggestionSeed())
                    setSort(value as 'newest' | 'random')
                }} />
            {sort === 'random' && <Button size="xs" variant="subtle" color="gray" onClick={() => setSeed(suggestionSeed())}>Neue Vorschläge</Button>}
        </Group>
        {sort === 'random' && <Text size="xs" c="dimmed">Zufällig zusammengestellt aus den eingelesenen Videos {activeCategory === 'all' ? 'deiner Abos' : 'dieser Kategorie'}.</Text>}
        <Group justify="space-between" gap="sm">
            <Button variant={watchLater ? 'filled' : 'light'} color="gray" leftSection={<Bookmark size={16} />}
                onClick={() => updateLocation(activeCategory, !watchLater)} aria-pressed={watchLater}>Später ansehen</Button>
            <Group gap="xs"><Badge variant="light" color="gray">{total} {total === 1 ? 'Video' : 'Videos'}</Badge>
                {sort === 'newest' && <button className="video-card__action" aria-label={viewMode === 'date' ? 'Rasteransicht' : 'Zeitansicht'}
                    onClick={() => setViewMode(viewMode === 'date' ? 'grid' : 'date')}>
                    {viewMode === 'date' ? <LayoutGrid size={18} /> : <CalendarDays size={18} />}</button>}</Group>
        </Group>
        <AnimatedTabs tabs={[{ id: 'all', label: 'Alle Quellen' }, { id: 'channel', label: 'Kanäle' }, { id: 'playlist', label: 'Playlists' }]}
            activeTab={filter} onTabChange={setFilter} />
        {!!record?.limitMinutes && <Text size="xs" c="dimmed">
            Heute {Math.floor(record.seconds / 60)} von {record.limitMinutes} Minuten genutzt
        </Text>}
        {error && <Alert color="red" title="Feed nicht verfügbar" role="alert">{error}
            <Button size="xs" variant="subtle" color="red" onClick={() => { void loadFeed() }}>Erneut versuchen</Button></Alert>}
        {lastUpdated && <Text size="xs" c="dimmed">Zuletzt aktualisiert um {new Date(lastUpdated).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</Text>}
        {syncError && <Alert color="orange" role="status">{syncError}</Alert>}
        {loading && !videos.length ? <Group justify="center" py="xl"><Loader color="gray" /></Group>
            : !videos.length && !error ? <div className="empty-state">
                <Bookmark size={28} />
                <div className="empty-state__title">{watchLater ? 'Deine Liste ist noch leer' : search ? 'Keine passenden Videos' : 'Noch keine Videos'}</div>
                <p className="empty-state__description">{watchLater ? 'Speichere Videos mit dem Lesezeichen für später.'
                    : search ? 'Die Suche berücksichtigt deine abonnierten Quellen und die gewählten Filter.'
                    : 'Abonniere einen Kanal oder aktualisiere deinen Feed.'}</p>
                {!watchLater && !search && <Button component="a" href="/sources" leftSection={<Plus size={16} />}>Kanäle abonnieren</Button>}
            </div> : sort === 'random' || viewMode === 'grid' ? <div className="video-grid">{videos.map(renderCard)}</div>
                : <Stack gap="xl">{[...groups].map(([label, items]) => <div key={label}>
                    <Text size="sm" fw={600} c="dimmed" mb="sm">{label}</Text>
                    <div className="video-grid">{items.map(renderCard)}</div>
                </div>)}</Stack>}
        {hasMore && <Button variant="subtle" color="gray" loading={loading} onClick={() => { void loadFeed(page + 1, true) }}>Mehr laden</Button>}
    </Stack></Container></PullToRefresh>
}
