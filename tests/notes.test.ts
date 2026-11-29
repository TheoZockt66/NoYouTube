import assert from 'node:assert/strict'
import test from 'node:test'
import { videoFromNote } from '../src/lib/notes'
import type { VideoNote } from '../src/lib/supabase'

test('a retained note can still open its original video after the subscription was removed', () => {
    const note: VideoNote = {
        id: 'note', user_id: 'owner', video_item_id: null, video_id: 'M7lc1UVf-VE',
        video_title: 'Saved video', channel_title: 'Saved channel', thumbnail_url: null, note: 'Keep this thought',
        created_at: '2026-11-29T12:00:00Z', updated_at: '2026-11-29T12:00:00Z',
    }
    const video = videoFromNote(note)
    assert.equal(video.id, '')
    assert.equal(video.user_id, 'owner')
    assert.equal(video.video_id, 'M7lc1UVf-VE')
    assert.equal(video.title, 'Saved video')
    assert.equal(video.url, 'https://www.youtube.com/watch?v=M7lc1UVf-VE')
})
