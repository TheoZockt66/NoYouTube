'use client'

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { notifications } from '@mantine/notifications'
import { useAuth } from './AuthProvider'
import { useUsageLimit } from './UsageLimitProvider'
import { VideoPlayerModal } from './VideoPlayerModal'
import { VideoNotesModal } from './VideoNotesModal'
import { supabase, type VideoItem } from '@/lib/supabase'
import { watchedState } from '@/lib/video-state'

const PlaybackContext = createContext<{ play: (video: VideoItem) => void, openNotes: (video: VideoItem) => void }>({ play: () => {}, openNotes: () => {} })

export function usePlayback() {
    return useContext(PlaybackContext)
}

export function PlaybackProvider({ children }: { children: ReactNode }) {
    const { user } = useAuth()
    const { blocked } = useUsageLimit()
    const [video, setVideo] = useState<VideoItem | null>(null)
    const [notesVideo, setNotesVideo] = useState<VideoItem | null>(null)
    useEffect(() => {
        if (!blocked) return
        const timer = window.setTimeout(() => setVideo(null), 0)
        return () => window.clearTimeout(timer)
    }, [blocked])
    const play = useCallback((next: VideoItem) => {
        if (!blocked) setVideo(next)
    }, [blocked])
    const openNotes = useCallback((next: VideoItem) => { if (!blocked) setNotesVideo(next) }, [blocked])

    const markWatched = useCallback(async (videoId: string) => {
        if (!user) return
        const state = watchedState(true)
        const { error } = await supabase.from('video_items').update(state)
            .eq('user_id', user.id).eq('video_id', videoId)
        if (error) {
            notifications.show({ color: 'red', message: 'Der Wiedergabestatus konnte nicht gespeichert werden.' })
        } else {
            window.dispatchEvent(new CustomEvent('noyoutube:watched', { detail: { videoId, ...state } }))
        }
    }, [user])

    return (
        <PlaybackContext.Provider value={{ play, openNotes }}>
            {children}
            {user && video && video.user_id === user.id && !blocked && (
                <VideoPlayerModal key={video.video_id} video={video} onClose={() => setVideo(null)} onEnded={markWatched} />
            )}
            {user && notesVideo && notesVideo.user_id === user.id && <VideoNotesModal video={notesVideo} opened={!blocked} onClose={() => setNotesVideo(null)} />}
        </PlaybackContext.Provider>
    )
}
