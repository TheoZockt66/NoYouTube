import { supabase, type VideoItem, type VideoNote } from './supabase'

export async function loadNotes(userId: string, videoId?: string) {
    const notes: VideoNote[] = []
    let offset = 0
    while (true) {
        let query = supabase.from('video_notes').select('*').eq('user_id', userId)
        if (videoId) query = query.eq('video_id', videoId)
        const { data, error } = await query.order('updated_at', { ascending: false }).order('id').range(offset, offset + 499)
        if (error) throw error
        notes.push(...(data as VideoNote[]))
        if (data.length < 500) break
        offset += 500
    }
    return notes.filter(note => note.note.trim())
}

export async function saveVideoNote(userId: string, video: VideoItem, text: string, id?: string) {
    const note = text.trim()
    if (!note) throw new Error('Bitte schreibe zuerst eine Notiz.')
    const values = {
        user_id: userId, video_item_id: video.id || null, video_id: video.video_id, video_title: video.title,
        channel_title: video.channel_title, thumbnail_url: video.thumbnail_high_url || video.thumbnail_medium_url || video.thumbnail_url,
        note, updated_at: new Date().toISOString(),
    }
    const query = id ? supabase.from('video_notes').update(values).eq('id', id).eq('user_id', userId)
        : supabase.from('video_notes').insert(values)
    const { data, error } = await query.select('*').single()
    if (error) throw error
    return data as VideoNote
}

export function videoFromNote(note: VideoNote): VideoItem {
    return {
        id: note.video_item_id || '', user_id: note.user_id, video_id: note.video_id, source_id: '',
        title: note.video_title, channel_title: note.channel_title, thumbnail_url: note.thumbnail_url,
        thumbnail_high_url: note.thumbnail_url, thumbnail_medium_url: null, channel_id: null,
        description: null, published_at: note.created_at, created_at: note.created_at,
        duration: null, view_count: null, watched: false, watched_at: null, bookmarked: false, hidden: false,
        url: `https://www.youtube.com/watch?v=${note.video_id}`,
    }
}
