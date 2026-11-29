'use client'

import { Modal, Stack, Text } from '@mantine/core'
import { VideoNotesPanel } from './VideoNotesPanel'
import type { VideoItem } from '@/lib/supabase'

export function VideoNotesModal({ video, opened, onClose }: { video: VideoItem, opened: boolean, onClose: () => void }) {
    return <Modal opened={opened} onClose={onClose} title="Videonotizen" size="lg" keepMounted>
        <Stack gap="md">
            <div><Text fw={600}>{video.title}</Text><Text size="sm" c="dimmed">{video.channel_title}</Text></div>
            <VideoNotesPanel key={video.video_id} video={video} onOpenAll={onClose} />
        </Stack>
    </Modal>
}
