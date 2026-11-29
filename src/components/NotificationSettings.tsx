'use client'

import { useEffect, useState } from 'react'
import { Alert, Button, Group, MultiSelect, Stack, Text } from '@mantine/core'
import { Bell } from 'lucide-react'
import { useAuth } from './AuthProvider'
import { supabase, type Category } from '@/lib/supabase'

function applicationKey(value: string) {
    const decoded = atob(value.replace(/-/g, '+').replace(/_/g, '/'))
    return Uint8Array.from(decoded, character => character.charCodeAt(0))
}

export function NotificationSettings() {
    const { user, session } = useAuth()
    const [categories, setCategories] = useState<Category[]>([])
    const [selected, setSelected] = useState<string[]>([])
    const [enabled, setEnabled] = useState(false)
    const [supported, setSupported] = useState(true)
    const [configured, setConfigured] = useState(false)
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [message, setMessage] = useState('')
    const [error, setError] = useState('')

    useEffect(() => {
        if (!user || !session) return
        let cancelled = false
        async function load() {
            const canPush = window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
            if (!canPush) {
                if (!cancelled) { setSupported(false)
                    setLoading(false) }
                return
            }
            try {
                await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
                const registration = await navigator.serviceWorker.ready
                const subscription = await registration.pushManager.getSubscription()
                const query = subscription ? `?${new URLSearchParams({ endpoint: subscription.endpoint })}` : ''
                const [response, result] = await Promise.all([
                    fetch(`/api/push${query}`, { headers: { Authorization: `Bearer ${session!.access_token}` } }),
                    supabase.from('categories').select('*').eq('user_id', user!.id).order('position'),
                ])
                const data = await response.json()
                if (!response.ok || result.error) throw new Error(data.error || 'Die Kategorien konnten nicht geladen werden.')
                if (cancelled) return
                setConfigured(data.configured)
                setCategories(result.data || [])
                setSelected(data.categoryIds)
                setEnabled(data.categoryIds.length > 0 && Notification.permission === 'granted')
            } catch (error) {
                if (!cancelled) setError(error instanceof Error ? error.message : 'Die Einstellungen konnten nicht geladen werden.')
            } finally {
                if (!cancelled) setLoading(false)
            }
        }
        void load()
        return () => { cancelled = true }
    }, [user, session])

    async function save() {
        if (!session || !selected.length) return
        setSaving(true)
        setError('')
        setMessage('')
        let created: PushSubscription | null = null
        try {
            const permission = await Notification.requestPermission()
            if (permission !== 'granted') throw new Error('Erlaube Benachrichtigungen in den Einstellungen deines Browsers, um diese Funktion zu nutzen.')
            const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
            if (!key) throw new Error('Benachrichtigungen sind für diese Installation noch nicht eingerichtet.')
            const registration = await navigator.serviceWorker.ready
            let subscription = await registration.pushManager.getSubscription()
            if (!subscription) {
                subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationKey(key) })
                created = subscription
            }
            const response = await fetch('/api/push', {
                method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
                body: JSON.stringify({ subscription: subscription.toJSON(), categoryIds: selected }),
            })
            const data = await response.json()
            if (!response.ok) throw new Error(data.error || 'Die Einstellungen konnten nicht gespeichert werden.')
            setEnabled(true)
            setMessage('Du erhältst auf diesem Gerät Benachrichtigungen für neue Videos in diesen Kategorien.')
        } catch (error) {
            if (created) await created.unsubscribe().catch(() => {})
            setError(error instanceof Error ? error.message : 'Benachrichtigungen konnten nicht aktiviert werden.')
        } finally { setSaving(false) }
    }

    async function disable() {
        if (!session) return
        setSaving(true)
        setError('')
        setMessage('')
        try {
            const registration = await navigator.serviceWorker.ready
            const subscription = await registration.pushManager.getSubscription()
            if (subscription) {
                const response = await fetch('/api/push', {
                    method: 'DELETE', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
                    body: JSON.stringify({ endpoint: subscription.endpoint }),
                })
                if (!response.ok) throw new Error('Benachrichtigungen konnten nicht deaktiviert werden.')
                await subscription.unsubscribe()
            }
            setEnabled(false)
            setMessage('Benachrichtigungen sind auf diesem Gerät deaktiviert.')
        } catch (error) {
            setError(error instanceof Error ? error.message : 'Benachrichtigungen konnten nicht deaktiviert werden.')
        } finally { setSaving(false) }
    }

    return <div><div className="section-label">Benachrichtigungen</div><Stack gap="sm">
        <Text size="sm" c="dimmed">Wähle die Kategorien, für die du auf diesem Gerät über neue Videos informiert werden möchtest.</Text>
        {!supported ? <Alert color="gray">Dieser Browser unterstützt hier keine Benachrichtigungen. Auf dem iPhone installiere NoYoutube zuerst über Safari auf dem Homebildschirm und öffne es dort. Die Anwendung benötigt eine sichere Verbindung.</Alert>
            : <>
                {!loading && !configured && !error && <Alert color="gray">Benachrichtigungen sind für diese Installation noch nicht eingerichtet.</Alert>}
                <MultiSelect label="Kategorien für Benachrichtigungen" placeholder="Kategorien auswählen" value={selected} onChange={setSelected}
                    data={categories.map(category => ({ value: category.id, label: category.name }))} disabled={loading || saving || !configured} />
                <Group><Button leftSection={<Bell size={16} />} onClick={save} loading={saving} disabled={loading || !configured || !selected.length}>
                    {enabled ? 'Auswahl speichern' : 'Benachrichtigungen aktivieren'}</Button>
                    {enabled && <Button variant="subtle" color="gray" onClick={disable} disabled={saving}>Deaktivieren</Button>}</Group>
                <Text size="xs" c="dimmed">Benachrichtigungen erscheinen nach der nächsten automatischen Aktualisierung. Die Auswahl gilt für dieses Gerät.</Text>
            </>}
        {message && <Text size="sm" c="green" role="status">{message}</Text>}
        {error && <Alert color="red" role="alert">{error}</Alert>}
    </Stack></div>
}
