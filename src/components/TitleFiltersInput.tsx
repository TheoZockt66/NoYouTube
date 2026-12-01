'use client'

import { useEffect, useId, useRef } from 'react'
import { ActionIcon, Button, Group, Stack, Text, TextInput } from '@mantine/core'
import { Plus, X } from 'lucide-react'

interface TitleFiltersInputProps {
    value: string[]
    onChange: (filters: string[]) => void
    disabled?: boolean
}

export function TitleFiltersInput({ value, onChange, disabled }: TitleFiltersInputProps) {
    const id = useId()
    const inputs = useRef<(HTMLInputElement | null)[]>([])
    const focusIndex = useRef<number | null>(null)
    const filters = value.length ? value : ['']

    useEffect(() => {
        if (focusIndex.current !== null) {
            inputs.current[focusIndex.current]?.focus()
            focusIndex.current = null
        }
    }, [value])

    return <Stack gap="xs" role="group" aria-labelledby={`${id}-label`} aria-describedby={`${id}-description`}>
        <Text id={`${id}-label`} size="sm" fw={500}>Titelfilter (optional)</Text>
        <Text id={`${id}-description`} size="xs" c="dimmed">
            Mindestens einer der Texte muss im Videotitel vorkommen. Ohne Filter werden alle Titel zugelassen.
            {' '}Großschreibung und zusätzliche Leerzeichen spielen keine Rolle.
        </Text>
        {filters.map((filter, index) => <Group key={index} gap="xs" wrap="nowrap">
            <TextInput aria-label={`Titelfilter ${index + 1}`} aria-describedby={`${id}-description`}
                placeholder={index === 0 ? 'z. B. 20:00 Uhr' : 'Weiterer Text im Titel'} value={filter}
                maxLength={200} disabled={disabled} size="md"
                ref={input => { inputs.current[index] = input }}
                onChange={event => onChange(filters.map((current, position) => position === index ? event.currentTarget.value : current))}
                style={{ flex: 1, minWidth: 0 }}
                styles={{ input: { backgroundColor: 'var(--subtle-bg)', color: 'var(--app-fg)', borderColor: 'var(--border-color)' } }} />
            <ActionIcon size={44} variant="subtle" color="gray" disabled={disabled || filters.length === 1 && !filter}
                aria-label={`Titelfilter ${index + 1} entfernen`} title="Filter entfernen"
                onClick={() => {
                    focusIndex.current = Math.max(0, Math.min(index, filters.length - 2))
                    onChange(filters.filter((_, position) => position !== index))
                }}><X size={18} /></ActionIcon>
        </Group>)}
        <Button size="sm" variant="subtle" color="gray" leftSection={<Plus size={16} />} disabled={disabled}
            style={{ alignSelf: 'flex-start', minHeight: 44 }} onClick={() => {
                focusIndex.current = filters.length
                onChange([...filters, ''])
            }}>Weiteren Filter hinzufügen</Button>
    </Stack>
}
