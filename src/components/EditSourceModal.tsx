/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useState, useEffect } from 'react';
import { TextInput, Button, Stack, Text, MultiSelect, Modal, Select } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useAuth } from './AuthProvider'
import { shortsDetectionDescription } from '@/lib/shorts'
import { parseTitleFilters, serializeTitleFilters } from '@/lib/title-filter'
import { TitleFiltersInput } from './TitleFiltersInput'
import { ImportLimitInput } from './ImportLimitInput'
import { getImportLimit } from '@/lib/import-limit'
import { supabase, Source, Category } from '@/lib/supabase';

interface EditSourceModalProps {
    opened: boolean;
    onClose: () => void;
    onSaved: () => void;
    source: Source | null;
    categories: Category[];
}

export function EditSourceModal({ opened, onClose, onSaved, source, categories }: EditSourceModalProps) {
    const { session } = useAuth()
    const [shortsSetting, setShortsSetting] = useState<string | null>(source?.exclude_shorts == null ? 'inherit' : source.exclude_shorts ? 'exclude' : 'include')
    const [assignmentsLoaded, setAssignmentsLoaded] = useState(false)
    const [title, setTitle] = useState(source?.title || '')
    const [titleFilters, setTitleFilters] = useState(() => parseTitleFilters(source?.title_filter))
    const [importLimit, setImportLimit] = useState(() => source ? getImportLimit(source) : 15)
    const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    // Load current data when modal opens
    useEffect(() => {
        let cancelled = false
        if (opened && source) {

            // Load current category assignments
            supabase
                .from('source_categories')
                .select('category_id')
                .eq('source_id', source.id)
                .then(({ data, error }) => {
                    if (cancelled) return
                    if (error) { setError('Die Kategorien konnten nicht geladen werden.')
                        return }
                    setSelectedCategories((data || []).map(d => d.category_id));
                    setAssignmentsLoaded(true)
                });
        }
        return () => { cancelled = true }
    }, [opened, source]);

    const handleSave = async () => {
        if (!source || !title.trim()) return;
        setLoading(true);
        setError('');

        try {
            // Update title
            const { error: updateErr } = await supabase.rpc('save_source_settings_with_import', {
                p_source_id: source.id, p_title: title.trim(), p_title_filter: serializeTitleFilters(titleFilters),
                p_exclude_shorts: shortsSetting === 'inherit' ? null : shortsSetting === 'exclude',
                p_category_ids: selectedCategories,
                p_import_limit: importLimit,
            })

            if (updateErr) {
                if (['PGRST202', '42703'].includes(updateErr.code)) {
                    throw new Error('Für den Importumfang fehlt noch das Datenbankupdate. Bitte führe das vorbereitete SQL Skript aus.')
                }
                throw updateErr
            }

            const response = await fetch('/api/sync', {
                method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
                body: JSON.stringify({ sourceId: source.id, force: true }),
            }).catch(() => null)
            const result = await response?.json().catch(() => null)
            if (!response?.ok || result?.error) notifications.show({ color: 'orange', message: 'Der Kanal wurde gespeichert. Bitte aktualisiere den Feed erneut, um weitere Videos zu importieren.' })

            window.dispatchEvent(new Event('noyoutube:feed-updated'))
            onSaved();
            onClose();
        } catch (err: any) {
            setError(err.message || 'Fehler beim Speichern');
        } finally {
            setLoading(false);
        }
    };

    const categoryOptions = categories.map(c => ({
        value: c.id,
        label: c.name,
    }));

    return (
        <Modal
            opened={opened}
            onClose={onClose}
            title="Quelle bearbeiten"
            closeButtonProps={{ 'aria-label': 'Schließen', size: 44, style: { color: 'var(--text-muted)' } }}
            classNames={{ inner: 'subscription-dialog__inner', content: 'subscription-dialog', header: 'subscription-dialog__header', body: 'subscription-dialog__body' }}
        >
            <Stack gap="md">
                <Select label="Shorts" description={`Eine eigene Vorgabe hat Vorrang vor der Kategorie. ${shortsDetectionDescription}`}
                    value={shortsSetting} onChange={setShortsSetting} allowDeselect={false}
                    data={[{ value: 'inherit', label: 'Kategorie übernehmen' }, { value: 'exclude', label: 'Shorts ausblenden' }, { value: 'include', label: 'Shorts anzeigen' }]} />
                <TextInput
                    label="Titel"
                    placeholder="Name der Quelle"
                    value={title}
                    onChange={(e) => setTitle(e.currentTarget.value)}
                    styles={{
                        input: { backgroundColor: 'var(--subtle-bg)', borderColor: 'var(--border-color)', color: 'var(--app-fg)' },
                        label: { color: 'var(--app-fg)' },
                    }}
                />

                {source && <ImportLimitInput type={source.type} value={importLimit} onChange={setImportLimit} disabled={loading} />}
                <TitleFiltersInput value={titleFilters} onChange={setTitleFilters} disabled={loading} />

                <MultiSelect
                    label="Kategorien"
                    placeholder="Kategorien auswählen..."
                    data={categoryOptions}
                    value={selectedCategories}
                    onChange={setSelectedCategories}
                    styles={{
                        input: { backgroundColor: 'var(--subtle-bg)', borderColor: 'var(--border-color)', color: 'var(--app-fg)' },
                        label: { color: 'var(--app-fg)' },
                        dropdown: { backgroundColor: 'var(--card-bg)', borderColor: 'var(--border-color)', color: 'var(--app-fg)' },
                    }}
                />

                <Button
                    onClick={handleSave}
                    loading={loading}
                    disabled={!title.trim() || !assignmentsLoaded}
                    styles={{ root: { backgroundColor: '#fff', color: '#000' } }}
                >
                    Speichern
                </Button>

                {error && <Text c="red" size="sm">{error}</Text>}
            </Stack>
        </Modal>
    );
}
