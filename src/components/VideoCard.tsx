/* eslint-disable @next/next/no-img-element */
'use client';

import { useState } from 'react';
import Link from 'next/link'
import { VideoItem } from '@/lib/supabase';
import { formatRelativeTime, formatDuration, formatViewCount } from '@/lib/youtube-utils';
import { Eye, Bookmark, BookmarkCheck, EyeOff, Play, Sparkles, ExternalLink, StickyNote } from 'lucide-react'
import { usePlayback } from './PlaybackProvider'
import { formatWatchedAt } from '@/lib/video-state'
import { VideoChatModal } from './VideoChatModal'

interface VideoCardProps {
    video: VideoItem;
    onToggleWatched?: (video: VideoItem) => void;
    onToggleBookmark?: (video: VideoItem) => void;
    onHide?: (video: VideoItem) => void;
    onPlay?: (video: VideoItem) => void;
    accessToken?: string;
}

export function VideoCard({ video, onToggleWatched, onToggleBookmark, onHide, onPlay, accessToken }: VideoCardProps) {
    const thumbnail = video.thumbnail_high_url || video.thumbnail_medium_url || video.thumbnail_url;
    const isChannel = video.source?.type === 'channel';

    const [summaryModalOpen, setSummaryModalOpen] = useState(false);
    const { openNotes } = usePlayback()

    return (
        <>
            <div className={`video-card ${video.watched ? 'video-card--watched' : ''}`}>
                <div
                    className="video-card__thumbnail"
                    onClick={() => onPlay?.(video)}
                    role="button"
                    tabIndex={0}
                    aria-label={`${video.title} abspielen`}
                    onKeyDown={event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            onPlay?.(video)
                        }
                    }}
                >
                    {thumbnail && (
                        <img
                            src={thumbnail}
                            alt={video.title}
                            loading="lazy"
                        />
                    )}
                    <div className="video-card__play-overlay">
                        <Play size={32} fill="white" />
                    </div>
                    {video.duration && (
                        <span className="video-card__duration">
                            {formatDuration(video.duration)}
                        </span>
                    )}
                </div>

                <div className="video-card__body">
                    <h3 className="video-card__title" onClick={() => onPlay?.(video)}>
                        {video.title}
                    </h3>

                    <div className="video-card__meta">
                        {isChannel && video.source ? <Link href={`/sources/${video.source.id}`} className="video-card__channel video-card__channel--link"
                            aria-label={`${video.channel_title || video.source.title} und Videos ansehen`}>{video.channel_title || video.source.title}</Link>
                            : <span className="video-card__channel">{video.channel_title}</span>}
                        <span className="video-card__dot">·</span>
                        <span className="video-card__date">{formatRelativeTime(video.published_at)}</span>
                        {video.view_count !== null && video.view_count !== undefined && (
                            <>
                                <span className="video-card__dot">·</span>
                                <span className="video-card__views">
                                    {formatViewCount(video.view_count)} Aufrufe
                                </span>
                            </>
                        )}
                    </div>

                    {video.watched && <p className="video-card__watched-status"><Eye size={12} />{formatWatchedAt(video.watched_at)}</p>}
                    <div className="video-card__actions">
                        <button
                            className={`video-card__action ${video.watched ? 'video-card__action--active' : ''}`}
                            onClick={() => onToggleWatched?.(video)}
                            title={video.watched ? 'Als ungesehen markieren' : 'Als gesehen markieren'}
                            aria-label={video.watched ? 'Als ungesehen markieren' : 'Als gesehen markieren'}
                            aria-pressed={video.watched}
                        >
                            <Eye size={16} />
                        </button>
                        <button
                            className={`video-card__action ${video.bookmarked ? 'video-card__action--active' : ''}`}
                            onClick={() => onToggleBookmark?.(video)}
                            title={video.bookmarked ? 'Aus Später ansehen entfernen' : 'Zu Später ansehen hinzufügen'}
                            aria-label={video.bookmarked ? 'Aus Später ansehen entfernen' : 'Zu Später ansehen hinzufügen'}
                            aria-pressed={video.bookmarked}
                        >
                            {video.bookmarked ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
                        </button>
                        <button
                            className="video-card__action"
                            onClick={() => onHide?.(video)}
                            title="Video ausblenden"
                        >
                            <EyeOff size={16} />
                        </button>

                        <button className="video-card__action" title="Videonotizen" aria-label={`Notizen zu ${video.title}`} onClick={() => openNotes(video)}>
                            <StickyNote size={16} />
                        </button>
                        <a className="video-card__action" href={`https://www.youtube.com/watch?v=${video.video_id}`}
                            target="_blank" rel="noopener" title="Auf YouTube öffnen" aria-label="Auf YouTube öffnen">
                            <ExternalLink size={16} />
                        </a>

                        <button className="video-card__action video-card__action--ai" onClick={() => setSummaryModalOpen(true)}
                            title="KI Analyse" aria-label={`KI Chats zu ${video.title}`}><Sparkles size={16} /></button>
                    </div>
                </div>
            </div>

            <VideoChatModal
                opened={summaryModalOpen}
                onClose={() => setSummaryModalOpen(false)}
                video={video}
                accessToken={accessToken}
            />
        </>
    );
}
