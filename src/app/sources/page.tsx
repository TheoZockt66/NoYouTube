'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link'
import { useRouter } from 'next/navigation';
import { Avatar, Container, Stack, Title, Group, Button, Text, Loader, Badge, ActionIcon } from '@mantine/core';
import { Plus, Tv, ListVideo, Trash2, RefreshCw, AlertCircle, ChevronRight, Edit2 } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { supabase, Source, Category } from '@/lib/supabase';
import { AddSourceModal } from '@/components/AddSourceModal';
import { EditSourceModal } from '@/components/EditSourceModal';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { formatRelativeTime } from '@/lib/youtube-utils';
import { notifications } from '@mantine/notifications'
import { parseTitleFilters } from '@/lib/title-filter'
import { importLimitLabel } from '@/lib/import-limit'

export default function SourcesPage() {
    const router = useRouter();
    const { user, loading: authLoading, session } = useAuth()
    const [error, setError] = useState('')
    const [sources, setSources] = useState<Source[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [loading, setLoading] = useState(true);
    const [showAddModal, setShowAddModal] = useState(false);
    const [deleteSource, setDeleteSource] = useState<Source | null>(null);
    const [editSource, setEditSource] = useState<Source | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [syncingId, setSyncingId] = useState<string | null>(null);

    useEffect(() => {
        if (!authLoading && !user) {
            router.push('/login');
        }
    }, [user, authLoading, router]);

    const loadData = async () => {
        if (!user) return;

        const [sourcesRes, categoriesRes] = await Promise.all([
            supabase
                .from('sources')
                .select('*, source_categories(category:categories(*))')
                .eq('user_id', user.id)
                .order('created_at', { ascending: false }),
            supabase
                .from('categories')
                .select('*')
                .eq('user_id', user.id)
                .order('position', { ascending: true }),
        ]);

        if (sourcesRes.error || categoriesRes.error) setError('Deine Abos konnten nicht geladen werden. Prüfe die Datenbankverbindung.')
        else setError('')
        setSources((sourcesRes.data || []).map(source => ({ ...source,
            categories: source.source_categories.map((link: { category: Category }) => link.category).filter(Boolean),
        })))
        setCategories(categoriesRes.data || []);
        setLoading(false);
    };

    useEffect(() => {
        const timer = window.setTimeout(() => { void loadData() }, 0)
        return () => window.clearTimeout(timer)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user]);

    const handleDelete = async () => {
        if (!deleteSource) return;
        setDeleting(true);

        const { error } = await supabase.from('sources').delete().eq('id', deleteSource.id)
        if (error) {
            notifications.show({ color: 'red', message: 'Das Abo konnte nicht entfernt werden.' })
            setDeleting(false)
            return
        }

        setSources(prev => prev.filter(s => s.id !== deleteSource.id));
        setDeleteSource(null);
        setDeleting(false);
    };

    const handleSyncSource = async (source: Source) => {
        setSyncingId(source.id);
        try {
            const response = await fetch('/api/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
                body: JSON.stringify({ sourceId: source.id }),
            });
            const data = await response.json()
            if (!response.ok || data.error) throw new Error(data.error || 'Die Synchronisierung ist fehlgeschlagen.')
            await loadData();
        } catch (err) {
            notifications.show({ color: 'red', message: err instanceof Error ? err.message : 'Die Synchronisierung ist fehlgeschlagen.' })
        } finally {
            setSyncingId(null);
        }
    };

    if (authLoading) {
        return (
            <Container size="sm" py="xl" style={{ display: 'flex', justifyContent: 'center' }}>
                <Loader color="white" />
            </Container>
        );
    }

    if (!user) return null;

    return (
        <Container size="sm" px="md" py="lg">
            <Stack gap="lg">
                {/* Header */}
                <Group justify="space-between" align="center">
                    <Title order={2}>Deine Abos</Title>
                    <Button
                        leftSection={<Plus size={16} />}
                        onClick={() => setShowAddModal(true)}
                        styles={{ root: { backgroundColor: '#fff', color: '#000' } }}
                    >
                        Abonnieren
                    </Button>
                </Group>

                <Text size="sm" style={{ opacity: 0.5 }}>
                    YouTube-Kanäle und Playlists, die deinen Feed füllen.
                </Text>
                {error && <Text c="red" role="alert">{error}</Text>}

                {/* Source list */}
                {loading ? (
                    <Stack gap="md">
                        {[1, 2, 3].map(i => (
                            <div key={i} className="skeleton" style={{ height: 80, borderRadius: 16 }} />
                        ))}
                    </Stack>
                ) : sources.length === 0 ? (
                    <div className="empty-state">
                        <div className="empty-state__icon">
                            <Tv size={28} />
                        </div>
                        <div className="empty-state__title">Keine Quellen</div>
                        <div className="empty-state__description">
                            Füge YouTube-Kanäle oder Playlists hinzu, um neue Videos zu erhalten.
                        </div>
                    </div>
                ) : (
                    <Stack gap="sm">
                        {sources.map(source => (
                            <div key={source.id} className="source-card">
                                <Link href={`/sources/${source.id}`} className="source-card__link" aria-label={`${source.title} und Videos ansehen`}>
                                <Avatar src={source.thumbnail_url} alt="" radius="xl" size={44}>
                                    {source.type === 'channel' ? (
                                        <Tv size={20} style={{ color: 'var(--text-muted)' }} />
                                    ) : (
                                        <ListVideo size={20} style={{ color: 'var(--text-muted)' }} />
                                    )}
                                </Avatar>

                                <div className="source-card__body">
                                    <div className="source-card__title">{source.title}</div>
                                    <div className="source-card__meta">
                                        <Badge
                                            size="xs"
                                            variant="light"
                                            color={source.type === 'channel' ? 'blue' : 'violet'}
                                            mr={4}
                                        >
                                            {source.type === 'channel' ? 'Kanal' : 'Playlist'}
                                        </Badge>
                                        <Badge size="xs" variant="light" color="gray" mr={4} style={{ maxWidth: '100%' }}
                                            title={`Importumfang: ${importLimitLabel(source)}`}>Import: {importLimitLabel(source)}</Badge>
                                        {parseTitleFilters(source.title_filter).map(filter => (
                                            <Badge key={filter} size="xs" variant="light" color="orange" mr={4}
                                                title={`Titelfilter: ${filter}`} style={{ maxWidth: '100%' }}>
                                                Filter: {filter}
                                            </Badge>
                                        ))}
                                        {source.last_sync_at && (
                                            <span>Sync: {formatRelativeTime(source.last_sync_at)}</span>
                                        )}
                                        {source.error_count > 0 && (
                                            <Badge size="xs" variant="light" color="red" ml={4} leftSection={<AlertCircle size={10} />}>
                                                Fehler
                                            </Badge>
                                        )}
                                        {source.categories?.map(category => <Badge key={category.id} size="xs" variant="light" color={category.color} mr={4}>{category.name}</Badge>)}
                                        <Badge size="xs" variant="light" color="gray">
                                            {source.exclude_shorts === null ? 'Shorts nach Kategorie' : source.exclude_shorts ? 'Ohne Shorts' : 'Mit Shorts'}
                                        </Badge>
                                    </div>
                                    <span className="source-card__open">Videos ansehen <ChevronRight size={14} aria-hidden="true" /></span>
                                </div>
                                </Link>

                                <div className="source-card__actions">
                                    <ActionIcon
                                        variant="subtle"
                                        color="gray"
                                        size="sm"
                                        onClick={() => setEditSource(source)}
                                        aria-label={`${source.title} bearbeiten`}
                                    >
                                        <Edit2 size={14} />
                                    </ActionIcon>
                                    <ActionIcon
                                        variant="subtle"
                                        color="gray"
                                        size="sm"
                                        onClick={() => handleSyncSource(source)}
                                        aria-label={`${source.title} aktualisieren`}
                                        loading={syncingId === source.id}
                                    >
                                        <RefreshCw size={14} />
                                    </ActionIcon>
                                    <ActionIcon
                                        variant="subtle"
                                        color="red"
                                        size="sm"
                                        onClick={() => setDeleteSource(source)}
                                        aria-label={`${source.title} entfernen`}
                                    >
                                        <Trash2 size={14} />
                                    </ActionIcon>
                                </div>
                            </div>
                        ))}
                    </Stack>
                )}
            </Stack>

            {/* Add Source Modal */}
            <AddSourceModal
                opened={showAddModal}
                onClose={() => setShowAddModal(false)}
                categories={categories}
                onSourceAdded={loadData}
                onCategoryCreated={category => setCategories(previous => previous.some(item => item.id === category.id) ? previous : [...previous, category])}
            />

            {/* Edit Source Modal */}
            <EditSourceModal
                key={editSource?.id || 'none'}
                opened={!!editSource}
                onClose={() => setEditSource(null)}
                onSaved={loadData}
                source={editSource}
                categories={categories}
            />

            {/* Delete Confirm */}
            <ConfirmDialog
                opened={!!deleteSource}
                onClose={() => setDeleteSource(null)}
                onConfirm={handleDelete}
                message={`"${deleteSource?.title}" und alle zugehörigen Videos werden gelöscht.`}
                loading={deleting}
            />
        </Container>
    );
}
