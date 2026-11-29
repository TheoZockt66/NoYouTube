/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useState } from 'react';
import { TextInput, Button, Stack, Group, Text, Badge, MultiSelect, Modal, Select } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { shortsDetectionDescription } from '@/lib/shorts'
import { Plus, Rss, Tv } from 'lucide-react';
import { supabase, Category } from '@/lib/supabase';
import { useAuth } from '@/components/AuthProvider';


interface AddSourceModalProps {
    opened: boolean;
    onClose: () => void;
    categories: Category[];
    onSourceAdded: () => void;
}

export function AddSourceModal({ opened, onClose, categories, onSourceAdded }: AddSourceModalProps) {
    const { user, session } = useAuth()
    const [shortsSetting, setShortsSetting] = useState<string | null>('inherit')
    const [sourceType, setSourceType] = useState<'channel' | 'playlist'>('channel');
    const [input, setInput] = useState('');
    const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [resolvedInfo, setResolvedInfo] = useState<{ title: string, externalId: string, uploadsPlaylistId?: string, thumbnailUrl?: string, description?: string } | null>(null)

    const handleResolve = async () => {
        setError('');
        setResolvedInfo(null);
        setLoading(true);

        try {
            const res = await fetch('/api/sources/resolve', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
                body: JSON.stringify({ type: sourceType, input }),
            });

            if (!res.ok) {
                const data = await res.json();
                throw new Error(data.error || 'Quelle konnte nicht gefunden werden');
            }

            const data = await res.json();
            setResolvedInfo(data);
        } catch (err: any) {
            setError(err.message || 'Fehler beim Auflösen der Quelle');
        } finally {
            setLoading(false);
        }
    };

    const handleAdd = async () => {
        if (!user || !resolvedInfo) return;
        setLoading(true);
        setError('');

        try {
            // Add source
            const { data: source, error: sourceErr } = await supabase
                .from('sources')
                .insert({
                    user_id: user.id,
                    type: sourceType,
                    external_id: resolvedInfo.externalId,
                    title: resolvedInfo.title,
                    uploads_playlist_id: resolvedInfo.uploadsPlaylistId || null,
                    thumbnail_url: resolvedInfo.thumbnailUrl || null,
                    description: resolvedInfo.description || null,
                    exclude_shorts: shortsSetting === 'inherit' ? null : shortsSetting === 'exclude',
                    active: true,
                })
                .select()
                .single();

            if (sourceErr) {
                if (sourceErr.code === '23505') {
                    throw new Error('Diese Quelle wurde bereits hinzugefügt');
                }
                throw sourceErr;
            }

            // Add category assignments
            if (selectedCategories.length > 0 && source) {
                const assignments = selectedCategories.map(catId => ({
                    source_id: source.id,
                    category_id: catId,
                }));

                const { error: assignmentError } = await supabase.from('source_categories').insert(assignments)
                if (assignmentError) {
                    await supabase.from('sources').delete().eq('id', source.id)
                    throw assignmentError
                }
            }

            // Trigger initial sync
            const syncResponse = await fetch('/api/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
                body: JSON.stringify({ sourceId: source.id }),
            }).catch(() => null)
            if (!syncResponse?.ok) notifications.show({ color: 'orange', message: 'Der Kanal wurde gespeichert. Die Videos konnten noch nicht geladen werden. Bitte aktualisiere den Feed.' })

            onSourceAdded();
            handleReset();
            onClose();
        } catch (err: any) {
            setError(err.message || 'Fehler beim Hinzufügen');
        } finally {
            setLoading(false);
        }
    };

    const handleReset = () => {
        setInput('');
        setSourceType('channel');
        setSelectedCategories([]);
        setShortsSetting('inherit')
        setResolvedInfo(null);
        setError('');
    };

    const categoryOptions = categories.map(c => ({
        value: c.id,
        label: c.name,
    }));

    return (
        <Modal
            opened={opened}
            onClose={() => { handleReset(); onClose(); }}
            title="Quelle hinzufügen"
            size="lg"
            styles={{
                header: { backgroundColor: '#0a0a0a', borderBottom: '1px solid rgba(255,255,255,0.1)' },
                body: { backgroundColor: '#0a0a0a' },
                content: { backgroundColor: '#0a0a0a' },
            }}
        >
            <Stack gap="md">
                <Group gap="sm">
                    <Button
                        variant={sourceType === 'channel' ? 'filled' : 'subtle'}
                        leftSection={<Tv size={16} />}
                        onClick={() => { setSourceType('channel'); setResolvedInfo(null); }}
                        color={sourceType === 'channel' ? 'white' : 'gray'}
                        styles={sourceType === 'channel' ? {
                            root: { backgroundColor: '#fff', color: '#000' }
                        } : {}}
                    >
                        Kanal
                    </Button>
                    <Button
                        variant={sourceType === 'playlist' ? 'filled' : 'subtle'}
                        leftSection={<Rss size={16} />}
                        onClick={() => { setSourceType('playlist'); setResolvedInfo(null); }}
                        color={sourceType === 'playlist' ? 'white' : 'gray'}
                        styles={sourceType === 'playlist' ? {
                            root: { backgroundColor: '#fff', color: '#000' }
                        } : {}}
                    >
                        Playlist
                    </Button>
                </Group>

                <TextInput
                    label={sourceType === 'channel' ? 'Kanal-URL oder Channel-ID' : 'Playlist-URL oder Playlist-ID'}
                    placeholder={
                        sourceType === 'channel'
                            ? 'https://www.youtube.com/@MrBeast oder UC...'
                            : 'https://www.youtube.com/playlist?list=PL... oder PL...'
                    }
                    value={input}
                    onChange={(e) => { setInput(e.currentTarget.value)
                        setResolvedInfo(null) }}
                    styles={{
                        input: { backgroundColor: '#111', border: '1px solid rgba(255,255,255,0.1)', color: '#fff' },
                        label: { color: 'rgba(255,255,255,0.7)' },
                    }}
                />

                {!resolvedInfo && (
                    <Button
                        onClick={handleResolve}
                        loading={loading}
                        disabled={!input.trim()}
                        styles={{ root: { backgroundColor: '#fff', color: '#000' } }}
                    >
                        Quelle prüfen
                    </Button>
                )}

                {resolvedInfo && (
                    <div className="resolve-result">
                        <Badge color="green" variant="light" size="sm">Gefunden</Badge>
                        <Text fw={600} mt="xs">{resolvedInfo.title}</Text>
                        <Text size="sm" style={{ opacity: 0.5 }}>{resolvedInfo.externalId}</Text>
                    </div>
                )}

                {resolvedInfo && (
                    <>
                        <MultiSelect
                            label="Kategorien (optional)"
                            placeholder="Kategorien auswählen..."
                            data={categoryOptions}
                            value={selectedCategories}
                            onChange={setSelectedCategories}
                            styles={{
                                input: { backgroundColor: '#111', border: '1px solid rgba(255,255,255,0.1)', color: '#fff' },
                                label: { color: 'rgba(255,255,255,0.7)' },
                                dropdown: { backgroundColor: '#1a1a1a', border: '1px solid rgba(255,255,255,0.1)' },
                            }}
                        />

                        <Select label="Shorts" description={`Eine eigene Vorgabe hat Vorrang vor der Kategorie. ${shortsDetectionDescription}`}
                            value={shortsSetting} onChange={setShortsSetting} allowDeselect={false}
                            data={[{ value: 'inherit', label: 'Kategorie übernehmen' }, { value: 'exclude', label: 'Shorts ausblenden' }, { value: 'include', label: 'Shorts anzeigen' }]} />

                        <Button
                            onClick={handleAdd}
                            loading={loading}
                            leftSection={<Plus size={16} />}
                            styles={{ root: { backgroundColor: '#fff', color: '#000' } }}
                        >
                            Quelle hinzufügen
                        </Button>
                    </>
                )}

                {error && (
                    <Text c="red" size="sm">{error}</Text>
                )}
            </Stack>
        </Modal>
    );
}
