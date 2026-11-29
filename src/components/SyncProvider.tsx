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
    const accessToken = session?.access_token

    const run = useCallback((manual = false): Promise<void> => {
        if (!user || !accessToken || blocked || document.visibilityState !== 'visible') return Promise.resolve()
        if (inFlight.current) return inFlight.current

        const work = async () => {
            try {
                if (!manual) {
                    const { data, error } = await supabase.from('sources').select('last_sync_at')
                        .eq('user_id', user.id).eq('active', true)
                    if (error) throw new Error('Die automatische Aktualisierung konnte deine Abos nicht laden.')
                    if (!data?.some(source => !source.last_sync_at || Date.now() - Date.parse(source.last_sync_at) >= 900000)) return
                }
                setSyncing(true)
                setError('')
                const response = await fetch('/api/sync', {
                    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
                    body: JSON.stringify({ force: manual }),
                })
                const data = await response.json()
                window.dispatchEvent(new Event('noyoutube:feed-updated'))
                if (!response.ok || data.error) throw new Error(data.error || 'Die Aktualisierung ist fehlgeschlagen.')
                setLastUpdated(new Date().toISOString())
                if (data.notificationWarning) notifications.show({ color: 'orange', message: data.notificationWarning })
            } catch (error) {
                const message = error instanceof Error ? error.message : 'Die Aktualisierung ist fehlgeschlagen.'
                setError(message)
                if (manual) notifications.show({ color: 'red', message })
            } finally { setSyncing(false) }
        }
        const promise = work().finally(() => { if (inFlight.current === promise) inFlight.current = null })
        inFlight.current = promise
        return promise
    }, [user, accessToken, blocked])

    const refresh = useCallback(() => run(true), [run])
    useEffect(() => {
        const timer = window.setTimeout(() => { void run() }, 0)
        const interval = window.setInterval(() => { void run() }, 900000)
        const visible = () => { if (document.visibilityState === 'visible') void run() }
        document.addEventListener('visibilitychange', visible)
        return () => {
            window.clearTimeout(timer)
            window.clearInterval(interval)
            document.removeEventListener('visibilitychange', visible)
        }
    }, [run])

    return <SyncContext.Provider value={{ syncing, error, lastUpdated, refresh }}>{children}</SyncContext.Provider>
}
