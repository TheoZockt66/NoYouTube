'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, RefreshCw } from 'lucide-react'

export function PullToRefresh({ children, onRefresh, refreshing, enabled = true }: {
    children: ReactNode
    onRefresh: () => Promise<void>
    refreshing: boolean
    enabled?: boolean
}) {
    const surface = useRef<HTMLDivElement>(null)
    const [distance, setDistance] = useState(0)

    useEffect(() => {
        const element = surface.current
        if (!element || !enabled || refreshing) return
        const previousOverscroll = document.documentElement.style.overscrollBehaviorY
        document.documentElement.style.overscrollBehaviorY = 'contain'
        let start: { x: number, y: number } | null = null
        let pulled = 0
        const reset = () => { start = null
            pulled = 0
            setDistance(0) }
        const touchStart = (event: TouchEvent) => {
            if (event.touches.length !== 1 || window.scrollY > 0) return
            const target = event.target
            if (target instanceof Element && target.closest('input, textarea, select, button, iframe, [role="slider"]')) return
            start = { x: event.touches[0].clientX, y: event.touches[0].clientY }
        }
        const touchMove = (event: TouchEvent) => {
            if (!start) return
            if (event.touches.length !== 1 || window.scrollY > 0) { reset()
                return }
            const x = event.touches[0].clientX - start.x
            const y = event.touches[0].clientY - start.y
            if (Math.abs(x) > 12 && Math.abs(x) > Math.abs(y)) { reset()
                return }
            if (y <= 0) { pulled = 0
                setDistance(0)
                return }
            if (y < 10) return
            if (event.cancelable) event.preventDefault()
            pulled = Math.min(96, y * 0.5)
            setDistance(pulled)
        }
        const touchEnd = () => {
            const shouldRefresh = pulled >= 64
            reset()
            if (shouldRefresh) void onRefresh()
        }
        element.addEventListener('touchstart', touchStart, { passive: true })
        element.addEventListener('touchmove', touchMove, { passive: false })
        element.addEventListener('touchend', touchEnd)
        element.addEventListener('touchcancel', reset)
        return () => {
            document.documentElement.style.overscrollBehaviorY = previousOverscroll
            element.removeEventListener('touchstart', touchStart)
            element.removeEventListener('touchmove', touchMove)
            element.removeEventListener('touchend', touchEnd)
            element.removeEventListener('touchcancel', reset)
        }
    }, [enabled, onRefresh, refreshing])

    return <div ref={surface} className="feed-refresh-surface">
        {(distance > 0 || refreshing) && <div className="pull-refresh-indicator" style={{ height: refreshing ? 48 : distance }} role="status">
            {refreshing ? <RefreshCw size={18} className="video-card__spin" /> : <ArrowDown size={18} />}
            <span>{refreshing ? 'Neue Videos werden geladen' : distance >= 64 ? 'Zum Aktualisieren loslassen' : 'Zum Aktualisieren herunterziehen'}</span>
        </div>}
        {children}
    </div>
}
