'use client'

import { Select } from '@mantine/core'
import { IMPORT_LIMITS } from '@/lib/import-limit'

interface ImportLimitInputProps {
    type: 'channel' | 'playlist'
    value: number | null
    onChange: (limit: number | null) => void
    disabled?: boolean
}

export function ImportLimitInput({ type, value, onChange, disabled }: ImportLimitInputProps) {
    const data = IMPORT_LIMITS.map(limit => ({ value: String(limit),
        label: type === 'channel' ? `Letzte ${limit} Veröffentlichungen` : `Erste ${limit} Einträge der Playlist` }))
    if (type === 'playlist') data.push({ value: 'all', label: 'Gesamte Playlist' })

    return <Select label="Importumfang" value={value === null ? 'all' : String(value)} allowDeselect={false}
        data={data} disabled={disabled} onChange={next => { if (next) onChange(next === 'all' ? null : Number(next)) }}
        description="Titelfilter und Shortsfilter werden danach angewendet. Bereits gespeicherte Videos bleiben erhalten."
        styles={{ input: { backgroundColor: 'var(--subtle-bg)', color: 'var(--app-fg)', borderColor: 'var(--border-color)' },
            label: { color: 'var(--app-fg)' },
            dropdown: { backgroundColor: 'var(--card-bg)', color: 'var(--app-fg)', borderColor: 'var(--border-color)' } }} />
}
