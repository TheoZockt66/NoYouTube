'use client'

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import Link from 'next/link'
import { Timer } from 'lucide-react'
import { useAuth } from './AuthProvider'
import { advanceUsage, isUsageBlocked, readUsage, type UsageRecord } from '@/lib/usage'

interface UsageContextValue {
    record: UsageRecord | null
    blocked: boolean
    storageError: boolean
    setLimit: (minutes: number) => void
}

const UsageContext = createContext<UsageContextValue>({ record: null, blocked: false, storageError: false, setLimit: () => {} })
export const useUsageLimit = () => useContext(UsageContext)

export function UsageLimitProvider({ children }: { children: ReactNode }) {
    const { user } = useAuth()
    return <UsageSession key={user?.id || 'signed-out'} userId={user?.id} >{children}</UsageSession>
}

function UsageSession({ children, userId }: { children: ReactNode, userId?: string }) {
    const pathname = usePathname()
    const [record, setRecord] = useState<UsageRecord | null>(null)
    const [storageError, setStorageError] = useState(false)
    const key = `noyoutube:usage:${userId}`
    const blocked = isUsageBlocked(record)

    const persist = useCallback((value: UsageRecord) => {
        try { localStorage.setItem(key, JSON.stringify(value)) } catch { setStorageError(true) }
        setRecord(value)
    }, [key])

    useEffect(() => {
        if (!userId) return
        let previousTick = Date.now()
        let active = document.visibilityState === 'visible' && pathname !== '/settings'
        let fallback: UsageRecord | null = null
        const tick = () => {
            const now = Date.now()
            let latest = fallback || readUsage(null, now)
            try { latest = readUsage(localStorage.getItem(key), now) } catch { setStorageError(true) }
            if (!active || isUsageBlocked(latest)) {
                previousTick = now
                fallback = latest
                setRecord(latest)
                return
            }
            const next = advanceUsage(latest, previousTick, now, active && !isUsageBlocked(latest))
            previousTick = now
            fallback = next
            persist(next)
        }
        const visibility = () => {
            tick()
            active = document.visibilityState === 'visible' && pathname !== '/settings'
        }
        const pagehide = () => { tick()
            active = false }
        const pageshow = () => { previousTick = Date.now()
            active = document.visibilityState === 'visible' && pathname !== '/settings' }
        const start = window.setTimeout(tick, 0)
        const interval = window.setInterval(tick, 1000)
        const storage = (event: StorageEvent) => {
            if (event.key === key) setRecord(readUsage(event.newValue, Date.now()))
        }
        window.addEventListener('storage', storage)
        window.addEventListener('pagehide', pagehide)
        window.addEventListener('pageshow', pageshow)
        document.addEventListener('visibilitychange', visibility)
        return () => {
            window.clearTimeout(start)
            window.clearInterval(interval)
            window.removeEventListener('storage', storage)
            window.removeEventListener('pagehide', pagehide)
            window.removeEventListener('pageshow', pageshow)
            document.removeEventListener('visibilitychange', visibility)
        }
    }, [userId, key, pathname, persist])

    const setLimit = useCallback((minutes: number) => {
        let current = record || readUsage(null, Date.now())
        try { current = readUsage(localStorage.getItem(key), Date.now()) } catch { setStorageError(true) }
        persist({ ...current, limitMinutes: Math.min(1440, Math.max(0, Math.floor(minutes))) })
    }, [key, persist, record])

    const showBlock = blocked && pathname !== '/settings'
    return <UsageContext.Provider value={{ record, blocked, storageError, setLimit }}>
        <div inert={showBlock || undefined}>{children}</div>
        {showBlock && <div className="usage-block" role="dialog" aria-modal="true" aria-labelledby="usage-title">
            <Timer size={36} />
            <h1 id="usage-title">Dein Tageslimit ist erreicht</h1>
            <p>Du hast NoYoutube heute {record?.limitMinutes} Minuten genutzt. Morgen geht es weiter.</p>
            <Link href="/settings" className="usage-settings-link">Zeitlimit verwalten</Link>
        </div>}
    </UsageContext.Provider>
}
