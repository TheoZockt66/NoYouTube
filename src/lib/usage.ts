export interface UsageRecord {
    date: string
    seconds: number
    limitMinutes: number
    lastRecordedAt: number
}

export function localDay(now: number) {
    const date = new Date(now)
    return `${date.getFullYear()}.${date.getMonth() + 1}.${date.getDate()}`
}

export function readUsage(raw: string | null, now: number): UsageRecord {
    let value: Partial<UsageRecord> = {}
    try { value = JSON.parse(raw || '{}') || {} } catch {}
    const limitMinutes = typeof value.limitMinutes === 'number' && Number.isFinite(value.limitMinutes)
        ? Math.min(1440, Math.max(0, Math.floor(value.limitMinutes))) : 0
    const sameDay = value.date === localDay(now)
    return {
        date: localDay(now), limitMinutes,
        seconds: sameDay && typeof value.seconds === 'number' && Number.isFinite(value.seconds) ? Math.max(0, value.seconds) : 0,
        lastRecordedAt: sameDay && typeof value.lastRecordedAt === 'number' && Number.isFinite(value.lastRecordedAt)
            ? Math.min(now, value.lastRecordedAt) : now,
    }
}

export function advanceUsage(record: UsageRecord, previousTick: number, now: number, active: boolean): UsageRecord {
    const midnight = new Date(now)
    midnight.setHours(0, 0, 0, 0)
    const sameDay = record.date === localDay(now)
    const start = Math.max(previousTick, record.lastRecordedAt, midnight.getTime(), now - 5000)
    const seconds = (sameDay ? record.seconds : 0) + (active ? Math.max(0, now - start) / 1000 : 0)
    return { ...record, date: localDay(now), seconds, lastRecordedAt: active ? now : record.lastRecordedAt }
}

export function isUsageBlocked(record: UsageRecord | null) {
    return !!record && record.limitMinutes > 0 && record.seconds >= record.limitMinutes * 60
}
