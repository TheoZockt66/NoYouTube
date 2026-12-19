'use client'

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { notifications } from '@mantine/notifications'
import { useAuth } from './AuthProvider'
import { useUsageLimit } from './UsageLimitProvider'
import { supabase } from '@/lib/supabase'

interface SyncContextValue {
    syncing: boolean
    error: string
    lastUpdated: string | null
    refresh: () => Promise<void>
}

const SyncContext = createContext<SyncContextValue>({ syncing: false, error: '', lastUpdated: null, refresh: async () => {} })
export const useSync = () => useContext(SyncContext)

export function SyncProvider({ children }: { children: ReactNode }) {
    const { user } = useAuth()
    return <SyncSession key={user?.id || 'signed-out'}>{children}</SyncSession>
}

function SyncSession({ children }: { children: ReactNode }) {
    const { user, session } = useAuth()
    const { blocked } = useUsageLimit()
    const [syncing, setSyncing] = useState(false)
    const [error, setError] = useState('')
    const [lastUpdated, setLastUpdated] = useState<string | null>(null)
    const inFlight = useRef<Promise<void> | null>(null)
    const manualRequested = useRef(false)
    const observedSync = useRef(0)
    const retryAfter = useRef(0)
    const accessToken = session?.access_token

    const run = useCallback((manual = false): Promise<void> => {
        if (!user || !accessToken || blocked || document.visibilityState !== 'visible') return Promise.resolve()
        if (manual) manualRequested.current = true
        if (inFlight.current) return inFlight.current

        const work = async () => {
            try {
                if (!manual) {
                    const { data, error } = await supabase.from('sources').select('last_sync_at')
                        .eq('user_id', user.id).eq('active', true)
                    if (error) throw new Error('Die automatische Aktualisierung konnte deine Abos nicht laden.')
                    const timestamps = (data || []).map(source => Date.parse(source.last_sync_at || ''))
                    const latest = Math.max(0, ...timestamps.filter(Number.isFinite))
                    if (observedSync.current && latest > observedSync.current) {
                        window.dispatchEvent(new Event('noyoutube:feed-updated'))
                    }
                    observedSync.current = Math.max(observedSync.current, latest)
                    if (!manualRequested.current && Date.now() < retryAfter.current) return
                    if (!manualRequested.current && !timestamps.some(time => !Number.isFinite(time) || Date.now() - time >= 900000)) return
                }
                setSyncing(true)
                setError('')
                const response = await fetch('/api/sync', {
                    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
                    body: JSON.stringify({ force: manualRequested.current }),
                })
                const data = await response.json()
                observedSync.current = Date.now()
                window.dispatchEvent(new Event('noyoutube:feed-updated'))
                if (!response.ok || data.error) throw new Error(data.error || 'Die Aktualisierung ist fehlgeschlagen.')
                retryAfter.current = 0
                setLastUpdated(new Date().toISOString())
                if (data.notificationWarning) notifications.show({ color: 'orange', message: data.notificationWarning })
            } catch (error) {
                retryAfter.current = Date.now() + 300000
                const message = error instanceof Error ? error.message : 'Die Aktualisierung ist fehlgeschlagen.'
                setError(message)
                if (manualRequested.current) notifications.show({ color: 'red', message })
            } finally {
                manualRequested.current = false
                setSyncing(false)
            }
        }
        const promise = work().finally(() => { if (inFlight.current === promise) inFlight.current = null })
        inFlight.current = promise
        return promise
    }, [user, accessToken, blocked])

    const refresh = useCallback(() => run(true), [run])
    useEffect(() => {
        const timer = window.setTimeout(() => { void run() }, 0)
        const interval = window.setInterval(() => { void run() }, 60000)
        const visible = () => { if (document.visibilityState === 'visible') void run() }
        window.addEventListener('online', visible)
        document.addEventListener('visibilitychange', visible)
        return () => {
            window.clearTimeout(timer)
            window.clearInterval(interval)
            window.removeEventListener('online', visible)
            document.removeEventListener('visibilitychange', visible)
        }
    }, [run])

    return <SyncContext.Provider value={{ syncing, error, lastUpdated, refresh }}>{children}</SyncContext.Provider>
}
