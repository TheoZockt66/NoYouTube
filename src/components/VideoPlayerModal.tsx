'use client'

import { useState, useEffect, useRef } from 'react'
import { FocusTrap } from '@mantine/core'
import { X, Minimize2, Maximize2, StickyNote, ExternalLink } from 'lucide-react'
import type { VideoItem } from '@/lib/supabase'
import { loadYouTubePlayer, type YouTubePlayer } from '@/lib/youtube-player'
import { playbackProgress } from '@/lib/playback-progress'
import { VideoNotesPanel } from './VideoNotesPanel'

interface VideoPlayerModalProps {
    video: VideoItem
    onClose: () => void
    onEnded: (videoId: string) => void
}

export function VideoPlayerModal({ video, onClose, onEnded }: VideoPlayerModalProps) {
    const { video_id: videoId, user_id: userId, title } = video
    const [minimized, setMinimized] = useState(false)
    const [showNotes, setShowNotes] = useState(false)
    const [error, setError] = useState('')
    const [autoplayBlocked, setAutoplayBlocked] = useState(false)
    const container = useRef<HTMLDivElement>(null)
    const player = useRef<YouTubePlayer | null>(null)
    const youtubeUrl = `https://www.youtube.com/watch?v=${videoId}`

    useEffect(() => {
        let cancelled = false
        const progress = playbackProgress(userId, videoId)
        let playing = false
        const save = () => {
            if (playing && player.current) progress.save(player.current.getCurrentTime())
        }
        const onVisibilityChange = () => {
            if (document.hidden) save()
        }
        const timer = window.setInterval(save, 5000)
        document.addEventListener('visibilitychange', onVisibilityChange)
        window.addEventListener('pagehide', save)
        const host = container.current
        loadYouTubePlayer().then(api => {
            if (cancelled || !host) return
            const mount = document.createElement('div')
            host.replaceChildren(mount)
            player.current = new api.Player(mount, {
                videoId,
                width: '100%',
                height: '100%',
                playerVars: { start: progress.start(), autoplay: 1, playsinline: 1, rel: 0, origin: window.location.origin },
                events: {
                    onReady: event => {
                        if (cancelled) return
                        event.target.playVideo()
                    },
                    onStateChange: event => {
                        if (cancelled) return
                        if (event.data === 0) {
                            playing = false
                            progress.save(0)
                            onEnded(videoId)
                        } else if (event.data === 1) {
                            playing = true
                            setAutoplayBlocked(false)
                        } else if (event.data === 2) {
                            save()
                            playing = false
                        }
                    },
                    onError: event => {
                        if (cancelled) return
                        setError([101, 150].includes(event.data)
                            ? 'Dieses Video darf nur direkt auf YouTube abgespielt werden.'
                            : event.data === 100 ? 'Dieses Video ist nicht mehr verfügbar.'
                            : 'YouTube konnte dieses Video nicht abspielen. Öffne es direkt auf YouTube.')
                    },
                    onAutoplayBlocked: () => { if (!cancelled) setAutoplayBlocked(true) },
                },
            })
        }).catch(() => {
            if (!cancelled) setError('Der Player ist nicht erreichbar. Prüfe deine Verbindung oder öffne das Video auf YouTube.')
        })
        return () => {
            window.clearInterval(timer)
            document.removeEventListener('visibilitychange', onVisibilityChange)
            window.removeEventListener('pagehide', save)
            save()
            cancelled = true
            player.current?.destroy()
            player.current = null
            host?.replaceChildren()
        }
    }, [videoId, userId, onEnded])

    return (
        <div className={minimized ? 'player-shell player-shell--compact' : 'video-modal-overlay'}
            onClick={minimized ? undefined : onClose}>
            <FocusTrap active={!minimized}>
                <section className={`video-modal persistent-player ${minimized ? 'persistent-player--compact' : ''}`}
                    role={minimized ? 'region' : 'dialog'} aria-modal={minimized ? undefined : true}
                    aria-label={title} onClick={event => event.stopPropagation()} onKeyDown={event => {
                        if (event.key === 'Escape') onClose()
                    }}>
                    <div className="video-modal__header">
                        <h3 className="video-modal__title">{title}</h3>
                        <div className="video-modal__header-actions">
                            {!minimized && <button className="video-modal__action" onClick={() => setShowNotes(!showNotes)}
                                aria-label="Notizen" aria-pressed={showNotes}><StickyNote size={16} /></button>}
                            <a className="video-modal__action" href={youtubeUrl} target="_blank" rel="noopener"
                                aria-label="Auf YouTube öffnen" title="Auf YouTube öffnen"><ExternalLink size={16} /></a>
                            <button className="video-modal__action" onClick={() => setMinimized(!minimized)}
                                aria-label={minimized ? 'Player vergrößern' : 'Player minimieren'}>
                                {minimized ? <Maximize2 size={16} /> : <Minimize2 size={16} />}
                            </button>
                            <button className="video-modal__close" onClick={onClose} aria-label="Player schließen"><X size={20} /></button>
                        </div>
                    </div>
                    <div className="video-modal__player" ref={container} />
                    {error && <p className="player-message" role="alert">{error}</p>}
                    {autoplayBlocked && <p className="player-message" role="status">Tippe im Player auf Wiedergabe.</p>}
                    {!minimized && <p className="player-message">
                        Für die Wiedergabe bei gesperrtem Bildschirm öffne das Video auf YouTube.
                        Dort hängt die Verfügbarkeit von deinem Konto und Gerät ab.
                    </p>}
                    <div className="video-modal__notes" hidden={minimized || !showNotes}>
                        <VideoNotesPanel video={video} onOpenAll={() => setMinimized(true)} />
                    </div>
                </section>
            </FocusTrap>
        </div>
    )
}
