'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Alert, Avatar, Badge, Button, Chip, Group, Loader, Modal, Select, Stack, Text, TextInput, Title } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { ArrowLeft, Check, ListVideo, Plus, RefreshCw, Search, Tv } from 'lucide-react'
import { useAuth } from '@/components/AuthProvider'
import { supabase, type Category } from '@/lib/supabase'
import { CATEGORY_COLORS, parseSourceInput } from '@/lib/youtube-utils'
import { shouldExcludeShorts, shortsDetectionDescription } from '@/lib/shorts'
import type { SourceCandidate } from '@/lib/source-discovery'
import { loadSubscriptionVideos, saveSubscription, type SavedSubscription, type ShortsSetting } from '@/lib/subscriptions'
import { TitleFiltersInput } from '@/components/TitleFiltersInput'
import { ImportLimitInput } from '@/components/ImportLimitInput'
import { getImportLimit } from '@/lib/import-limit'

interface AddSourceModalProps {
    opened: boolean
    onClose: () => void
    categories: Category[]
    initialCategoryId?: string
    onSourceAdded: () => void
    onCategoryCreated?: (category: Category) => void
}

const primaryButtonStyles = { root: { backgroundColor: 'var(--app-fg)', color: 'var(--app-bg)' } }
const secondaryButtonStyles = { root: { backgroundColor: 'transparent', color: 'var(--app-fg)', borderColor: 'var(--border-color)' } }
const inputStyles = { input: { backgroundColor: 'var(--subtle-bg)', color: 'var(--app-fg)', borderColor: 'var(--border-color)' }, label: { color: 'var(--app-fg)' } }

export function AddSourceModal(props: AddSourceModalProps) {
    const [saving, setSaving] = useState(false)
    return <Modal opened={props.opened} onClose={() => { if (!saving) props.onClose() }} title="Abonnieren" size={640}
        zIndex={2200} closeOnEscape={!saving} closeOnClickOutside={!saving}
        closeButtonProps={{ 'aria-label': 'Schließen', disabled: saving, size: 44, style: { color: 'var(--text-muted)' } }}
        classNames={{ inner: 'subscription-dialog__inner', content: 'subscription-dialog', header: 'subscription-dialog__header', body: 'subscription-dialog__body' }}>
        {props.opened && <SubscriptionFlow {...props} onSavingChange={setSaving} />}
    </Modal>
}

function CandidateInfo({ candidate }: { candidate: SourceCandidate }) {
    return <Group wrap="nowrap" align="flex-start" className="subscription-candidate__identity">
        <Avatar src={candidate.thumbnailUrl || null} alt="" size={48} radius="xl">
            {candidate.type === 'playlist' ? <ListVideo size={22} /> : <Tv size={22} />}
        </Avatar>
        <div className="subscription-candidate__text">
            <Text fw={600}>{candidate.title}</Text>
            <Text size="xs" c="dimmed">{candidate.handle || (candidate.type === 'playlist' ? 'Playlist' : 'Kanal')}</Text>
            {candidate.description && <Text size="sm" c="dimmed" lineClamp={2} mt={4}>{candidate.description}</Text>}
        </div>
    </Group>
}

interface SubscriptionProgress {
    source: SavedSubscription
    status: 'loading' | 'ready' | 'failed'
    alreadySubscribed?: boolean
    videosNew?: number
}

function SubscriptionFlow({ categories, initialCategoryId, onSourceAdded, onCategoryCreated, onClose, onSavingChange }:
    AddSourceModalProps & { onSavingChange: (saving: boolean) => void }) {
    const { user, session } = useAuth()
    const token = session?.access_token
    const [input, setInput] = useState('')
    const [debouncedInput] = useDebouncedValue(input.trim(), 600)
    const [results, setResults] = useState<SourceCandidate[] | null>(null)
    const [selected, setSelected] = useState<SourceCandidate | null>(null)
    const [searching, setSearching] = useState(false)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const [selectedCategories, setSelectedCategories] = useState<string[]>(initialCategoryId ? [initialCategoryId] : [])
    const [extraCategories, setExtraCategories] = useState<Category[]>([])
    const [shortsSetting, setShortsSetting] = useState<ShortsSetting>('inherit')
    const [titleFilters, setTitleFilters] = useState<string[]>([])
    const [importLimit, setImportLimit] = useState<number | null | undefined>(undefined)
    const [categoryForm, setCategoryForm] = useState(false)
    const [categoryName, setCategoryName] = useState('')
    const [creatingCategory, setCreatingCategory] = useState(false)
    const [categoryError, setCategoryError] = useState('')
    const [progress, setProgress] = useState<SubscriptionProgress | null>(null)
    const request = useRef<AbortController | null>(null)
    const lastLookup = useRef('')
    const savePending = useRef(false)
    const availableCategories = [...categories, ...extraCategories.filter(extra => !categories.some(category => category.id === extra.id))]
    const chosenCategories = availableCategories.filter(category => selectedCategories.includes(category.id))
    const excludeShorts = shouldExcludeShorts({ exclude_shorts: shortsSetting === 'inherit' ? null : shortsSetting === 'exclude' }, chosenCategories)

    const lookup = useCallback(async (value: string) => {
        if (!token || !value.trim() || request.current && lastLookup.current === value.trim()) return
        request.current?.abort()
        const controller = new AbortController()
        request.current = controller
        lastLookup.current = value.trim()
        setSearching(true)
        setError('')
        setResults(null)
        setSelected(null)
        try {
            const response = await fetch('/api/sources/search', {
                method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ input: value }), signal: controller.signal,
            })
            const data = await response.json()
            if (!response.ok) throw new Error(data.error || 'Die Kanalsuche ist gerade nicht verfügbar.')
            if (controller.signal.aborted) return
            setResults(data.results)
            if (data.direct && data.results.length === 1) setSelected(data.results[0])
        } catch (error) {
            if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Die Suche ist fehlgeschlagen.')
        } finally {
            if (!controller.signal.aborted) { setSearching(false)
                request.current = null }
        }
    }, [token])

    useEffect(() => {
        const parsed = parseSourceInput(debouncedInput)
        if (!selected && !progress && parsed && parsed.type !== 'search' && debouncedInput === input.trim() && lastLookup.current !== debouncedInput) {
            const timer = window.setTimeout(() => { void lookup(debouncedInput) }, 0)
            return () => window.clearTimeout(timer)
        }
    }, [debouncedInput, input, selected, progress, lookup])
    useEffect(() => () => { request.current?.abort() }, [])

    function changeInput(value: string) {
        request.current?.abort()
        request.current = null
        lastLookup.current = ''
        setInput(value)
        setSelected(null)
        setResults(null)
        setSearching(false)
        setError('')
    }

    async function createCategory(event: FormEvent) {
        event.preventDefault()
        if (!user || !categoryName.trim() || creatingCategory || savePending.current) return
        setCategoryError('')
        setCreatingCategory(true)
        try {
            const name = categoryName.trim()
            let category = availableCategories.find(category => category.name.toLocaleLowerCase() === name.toLocaleLowerCase())
            if (!category) {
                const result = await supabase.from('categories').insert({
                    user_id: user.id, name, color: CATEGORY_COLORS[0], exclude_shorts: true,
                    position: Math.max(-1, ...availableCategories.map(category => category.position)) + 1,
                }).select().single()
                if (result.error) {
                    if (result.error.code !== '23505') throw result.error
                    const existing = await supabase.from('categories').select('*').eq('user_id', user.id).eq('name', name).single()
                    if (existing.error) throw existing.error
                    category = existing.data as Category
                } else category = result.data as Category
                setExtraCategories(previous => [...previous, category!])
                onCategoryCreated?.(category)
            }
            setSelectedCategories(previous => [...new Set([...previous, category.id])])
            setCategoryName('')
            setCategoryForm(false)
        } catch {
            setCategoryError('Die Kategorie konnte nicht gespeichert werden. Deine Auswahl bleibt erhalten.')
        } finally { setCreatingCategory(false) }
    }

    async function loadVideos(source: SavedSubscription) {
        if (!token) return
        setProgress({ source, status: 'loading' })
        try {
            const videosNew = await loadSubscriptionVideos(source.id, token)
            setProgress(current => current?.source.id === source.id ? { source, status: 'ready', videosNew } : current)
            window.dispatchEvent(new Event('noyoutube:feed-updated'))
        } catch {
            setProgress(current => current?.source.id === source.id ? { source, status: 'failed' } : current)
        } finally { onSourceAdded() }
    }

    async function subscribe() {
        if (!user || !token || !selected || savePending.current || creatingCategory) return
        savePending.current = true
        setSaving(true)
        onSavingChange(true)
        setError('')
        let saved: Awaited<ReturnType<typeof saveSubscription>> | undefined
        try {
            saved = await saveSubscription(supabase, user.id, selected, chosenCategories.map(category => category.id), shortsSetting, titleFilters, importLimit)
            setProgress({ source: saved.source, status: saved.alreadySubscribed ? 'ready' : 'loading', alreadySubscribed: saved.alreadySubscribed })
            onSourceAdded()
        } catch (error) {
            setError(error instanceof Error ? error.message : 'Das Abo konnte nicht gespeichert werden.')
        } finally {
            savePending.current = false
            setSaving(false)
            onSavingChange(false)
        }
        if (saved && !saved.alreadySubscribed) await loadVideos(saved.source)
    }

    function addAnother() {
        setProgress(null)
        changeInput('')
        setSelectedCategories(initialCategoryId ? [initialCategoryId] : [])
        setShortsSetting('inherit')
        setTitleFilters([])
        setImportLimit(undefined)
        setCategoryForm(false)
        setCategoryName('')
        setCategoryError('')
    }

    if (progress) return <Stack gap="lg" className="subscription-flow">
        <Group wrap="nowrap"><div className="subscription-success-icon"><Check size={24} /></div>
            <div><Title order={3}>{progress.alreadySubscribed ? 'Bereits abonniert' : progress.source.type === 'channel' ? 'Kanal abonniert' : 'Playlist abonniert'}</Title>
                <Text c="dimmed">{progress.source.title}</Text></div></Group>
        {progress.status === 'loading' && <Group role="status" aria-live="polite"><Loader size="sm" color="gray" /><Text>Dein Abo ist gespeichert. Videos werden geladen.</Text></Group>}
        {progress.status === 'ready' && !progress.alreadySubscribed && <Text role="status" aria-live="polite">
            {progress.videosNew ? `${progress.videosNew} ${progress.videosNew === 1 ? 'neues Video' : 'neue Videos'} eingelesen.`
                : progress.source.title_filter ? 'Noch keine passenden Videos für deine Filter eingelesen.' : 'Deine Videoliste ist aktuell.'}</Text>}
        {progress.status === 'failed' && <Alert color="orange" role="alert" title="Dein Abo bleibt gespeichert">
            Die Videos konnten noch nicht geladen werden. Du kannst den Abruf erneut starten.
            <Button mt="sm" variant="light" color="orange" leftSection={<RefreshCw size={16} />}
                onClick={() => { void loadVideos(progress.source) }}>Videos erneut laden</Button>
        </Alert>}
        <div className="subscription-result-actions">
            <Button component={Link} href={`/sources/${progress.source.id}`} onClick={onClose} styles={primaryButtonStyles} fullWidth>Videos ansehen</Button>
            <Button component={Link} href={initialCategoryId ? `/?category=${initialCategoryId}` : '/'} variant="default" onClick={onClose}
                styles={secondaryButtonStyles} fullWidth>Zum Feed</Button>
        </div>
        <Button variant="subtle" color="gray" disabled={progress.status === 'loading'} onClick={addAnother}
            leftSection={<Plus size={16} />}>Weiteren Kanal hinzufügen</Button>
    </Stack>

    return <Stack gap="lg" className="subscription-flow">
        <form onSubmit={event => { event.preventDefault()
            void lookup(input) }}>
            <Stack gap="sm">
                <TextInput label="Kanal suchen oder Link einfügen" placeholder="Name, @Name oder Kanaladresse" data-autofocus
                    value={input} maxLength={500} disabled={saving} onChange={event => changeInput(event.currentTarget.value)}
                    leftSection={<Search size={16} />} styles={inputStyles} />
                {!selected && <Button type="submit" loading={searching} disabled={!input.trim() || saving} styles={primaryButtonStyles}
                    leftSection={<Search size={16} />}>Suchen</Button>}
            </Stack>
        </form>
        {!selected && <Text size="xs" c="dimmed">Auch Playlistlinks werden automatisch erkannt.</Text>}
        {error && <Alert color="red" role="alert">{error}</Alert>}
        {searching && <Text size="sm" c="dimmed" role="status">Kanäle werden gesucht.</Text>}
        {!selected && results && <Stack gap="sm" role="region" aria-label="Suchergebnisse">
            <Text size="sm" c="dimmed" role="status">{results.length ? `${results.length} Treffer gefunden` : 'Keine passenden Kanäle gefunden. Versuche einen anderen Namen oder eine Kanaladresse.'}</Text>
            {results.map(candidate => <button key={`${candidate.type}:${candidate.externalId}`} type="button" className="subscription-candidate"
                onClick={() => setSelected(candidate)} aria-label={`${candidate.title} auswählen`}>
                <CandidateInfo candidate={candidate} />
                {candidate.subscriptionId && <Badge variant="light" color="gray" mt="sm">Bereits abonniert</Badge>}
            </button>)}
        </Stack>}
        {selected && <>
            <div className="subscription-selection"><CandidateInfo candidate={selected} /></div>
            <Button variant="subtle" color="gray" size="xs" onClick={() => setSelected(null)} disabled={saving}
                leftSection={<ArrowLeft size={14} />} style={{ alignSelf: 'flex-start' }}>Auswahl ändern</Button>
            {selected.subscriptionId ? <Stack gap="sm"><Text>Du hast {selected.title} bereits abonniert.</Text>
                <Button component={Link} href={`/sources/${selected.subscriptionId}`} onClick={onClose} styles={primaryButtonStyles}>Videos ansehen</Button>
            </Stack> : <>
                <Stack gap="sm"><Text fw={600}>Kategorien auswählen</Text>
                    <Text size="sm" c="dimmed">Du kannst mehrere auswählen oder ohne Kategorie abonnieren.</Text>
                    <Chip.Group multiple value={selectedCategories} onChange={setSelectedCategories}>
                        <Group gap="xs">{availableCategories.map(category => <Chip key={category.id} value={category.id}
                            disabled={saving} className="subscription-category" color={category.color} variant="outline"
                            styles={{ label: { color: 'var(--app-fg)', backgroundColor: 'var(--subtle-bg)' } }}>{category.name}</Chip>)}</Group>
                    </Chip.Group>
                    {!categoryForm ? <Button variant="subtle" color="gray" leftSection={<Plus size={16} />} disabled={saving}
                        onClick={() => { setCategoryForm(true)
                            setCategoryError('') }} style={{ alignSelf: 'flex-start' }}>Neue Kategorie</Button>
                        : <form onSubmit={event => { void createCategory(event) }} className="subscription-new-category"><Stack gap="sm">
                            <TextInput label="Name der neuen Kategorie" value={categoryName} maxLength={80} required
                                disabled={creatingCategory || saving} onChange={event => setCategoryName(event.currentTarget.value)} styles={inputStyles} />
                            <Group><Button type="submit" loading={creatingCategory} disabled={!categoryName.trim() || saving} styles={primaryButtonStyles}>Kategorie erstellen</Button>
                                <Button variant="subtle" color="gray" disabled={creatingCategory || saving} onClick={() => setCategoryForm(false)}>Abbrechen</Button></Group>
                            {categoryError && <Text c="red" role="alert" size="sm">{categoryError}</Text>}
                        </Stack></form>}
                </Stack>
                <ImportLimitInput type={selected.type} value={getImportLimit({ type: selected.type, import_limit: importLimit })}
                    onChange={setImportLimit} disabled={saving} />
                <TitleFiltersInput value={titleFilters} onChange={setTitleFilters} disabled={saving} />
                <div className="subscription-shorts"><Text size="sm">{excludeShorts ? 'Shorts werden ausgeblendet.' : 'Shorts werden angezeigt.'}</Text>
                    <details><summary>Shorts Einstellungen</summary><Select mt="sm" label="Shorts für dieses Abo"
                        value={shortsSetting} onChange={value => { if (value) setShortsSetting(value as ShortsSetting) }} allowDeselect={false}
                        disabled={saving} data={[{ value: 'inherit', label: 'Kategorie übernehmen' }, { value: 'exclude', label: 'Shorts ausblenden' }, { value: 'include', label: 'Shorts anzeigen' }]}
                        description={shortsDetectionDescription} styles={{ ...inputStyles,
                            dropdown: { backgroundColor: 'var(--card-bg)', color: 'var(--app-fg)', borderColor: 'var(--border-color)' } }} /></details>
                </div>
                <Button size="md" loading={saving} disabled={creatingCategory} onClick={() => { void subscribe() }} styles={primaryButtonStyles}
                    leftSection={<Plus size={16} />}>{selected.type === 'playlist' ? 'Playlist abonnieren' : 'Abonnieren'}</Button>
            </>}
        </>}
    </Stack>
}
