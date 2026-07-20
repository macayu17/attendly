export type NotificationNoticeType =
    | 'class-reminder'
    | 'low-attendance'
    | 'weekly-summary'
    | 'end-session'

export type BrowserNotificationPermission = NotificationPermission | 'unsupported'

export interface NotificationNotice {
    type: NotificationNoticeType
    title: string
    body: string
    tag?: string
    url?: string
    icon?: string
    badge?: string
    requireInteraction?: boolean
    silent?: boolean
    metadata?: Record<string, string | number | boolean | null>
}

export interface BrowserNotificationResult {
    delivered: boolean
    permission: BrowserNotificationPermission
    reason?: 'unsupported' | 'permission-default' | 'permission-denied' | 'error' | 'preferences-disabled' | 'channel-disabled'
}

export interface ClassReminderNoticeInput {
    subjectName: string
    subjectCode?: string | null
    startsAt?: string
    minutesUntil?: number
    room?: string | null
    url?: string
}

export interface LowAttendanceNoticeInput {
    subjectName: string
    percentage: number
    requiredPercentage: number
    recoveryClasses?: number
    url?: string
}

export interface WeeklyAttendanceNoticeInput {
    overallPercentage: number
    totalClasses: number
    presentClasses: number
    absentClasses: number
    lowSubjectCount?: number
    url?: string
}

export interface EndSessionNoticeInput {
    subjectName: string
    status: 'present' | 'absent' | 'cancelled'
    sessionNumber?: number
    percentage?: number
    bunkBuffer?: number
    recoveryClasses?: number
    url?: string
}

const DEFAULT_ICON = '/logo.svg'
const DEFAULT_BADGE = '/icon-192.png'

export function isBrowserNotificationSupported(): boolean {
    return typeof window !== 'undefined' && 'Notification' in window
}

export function getBrowserNotificationPermission(): BrowserNotificationPermission {
    if (!isBrowserNotificationSupported()) return 'unsupported'
    return window.Notification.permission
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermission> {
    if (!isBrowserNotificationSupported()) return 'unsupported'

    if (window.Notification.permission === 'granted' || window.Notification.permission === 'denied') {
        return window.Notification.permission
    }

    return window.Notification.requestPermission()
}

export function sendBrowserNotification(notice: NotificationNotice): BrowserNotificationResult {
    const permission = getBrowserNotificationPermission()

    if (permission === 'unsupported') {
        return { delivered: false, permission, reason: 'unsupported' }
    }

    if (permission === 'default') {
        return { delivered: false, permission, reason: 'permission-default' }
    }

    if (permission === 'denied') {
        return { delivered: false, permission, reason: 'permission-denied' }
    }

    try {
        const browserNotification = new window.Notification(notice.title, {
            body: notice.body,
            tag: notice.tag,
            icon: notice.icon ?? DEFAULT_ICON,
            badge: notice.badge ?? DEFAULT_BADGE,
            requireInteraction: notice.requireInteraction,
            silent: notice.silent,
        })

        if (notice.url) {
            browserNotification.onclick = () => {
                window.focus()
                window.location.assign(resolveNotificationUrl(notice.url!))
                browserNotification.close()
            }
        }

        return { delivered: true, permission }
    } catch {
        return { delivered: false, permission, reason: 'error' }
    }
}

export function buildClassReminderNotice(input: ClassReminderNoticeInput): NotificationNotice {
    const subjectLabel = input.subjectCode
        ? `${input.subjectCode} - ${input.subjectName}`
        : input.subjectName
    const timing = input.minutesUntil != null
        ? `starts in ${input.minutesUntil} min`
        : input.startsAt
            ? `starts at ${input.startsAt}`
            : 'starts soon'
    const room = input.room ? ` in ${input.room}` : ''

    return {
        type: 'class-reminder',
        title: 'Class reminder',
        body: `${subjectLabel} ${timing}${room}.`,
        tag: `class-reminder:${slug(subjectLabel)}:${input.startsAt ?? input.minutesUntil ?? 'soon'}`,
        url: input.url,
        metadata: {
            subjectName: input.subjectName,
            subjectCode: input.subjectCode ?? null,
            startsAt: input.startsAt ?? null,
            minutesUntil: input.minutesUntil ?? null,
            room: input.room ?? null,
        },
    }
}

export function buildLowAttendanceNotice(input: LowAttendanceNoticeInput): NotificationNotice {
    const recoveryText = input.recoveryClasses != null && input.recoveryClasses > 0
        ? ` Attend the next ${input.recoveryClasses} class${input.recoveryClasses === 1 ? '' : 'es'} to recover.`
        : ''

    return {
        type: 'low-attendance',
        title: 'Low attendance alert',
        body: `${input.subjectName} is at ${formatPercent(input.percentage)}. Required: ${formatPercent(input.requiredPercentage)}.${recoveryText}`,
        tag: `low-attendance:${slug(input.subjectName)}`,
        url: input.url,
        requireInteraction: true,
        metadata: {
            subjectName: input.subjectName,
            percentage: input.percentage,
            requiredPercentage: input.requiredPercentage,
            recoveryClasses: input.recoveryClasses ?? null,
        },
    }
}

export function buildWeeklyAttendanceNotice(input: WeeklyAttendanceNoticeInput): NotificationNotice {
    const lowText = input.lowSubjectCount && input.lowSubjectCount > 0
        ? ` ${input.lowSubjectCount} subject${input.lowSubjectCount === 1 ? '' : 's'} need attention.`
        : ''

    return {
        type: 'weekly-summary',
        title: 'Weekly attendance summary',
        body: `${formatPercent(input.overallPercentage)} overall from ${input.totalClasses} classes: ${input.presentClasses} present, ${input.absentClasses} absent.${lowText}`,
        tag: 'weekly-attendance-summary',
        url: input.url,
        metadata: {
            overallPercentage: input.overallPercentage,
            totalClasses: input.totalClasses,
            presentClasses: input.presentClasses,
            absentClasses: input.absentClasses,
            lowSubjectCount: input.lowSubjectCount ?? null,
        },
    }
}

export function buildEndSessionNotice(input: EndSessionNoticeInput): NotificationNotice {
    const sessionLabel = input.sessionNumber ? `Session ${input.sessionNumber}` : 'Session'
    const statusLabel = input.status === 'present'
        ? 'marked present'
        : input.status === 'absent'
            ? 'marked absent'
            : 'cancelled'
    const attendanceText = input.percentage != null ? ` Attendance is now ${formatPercent(input.percentage)}.` : ''
    const actionText = input.recoveryClasses != null && input.recoveryClasses > 0
        ? ` Need ${input.recoveryClasses} class${input.recoveryClasses === 1 ? '' : 'es'} to recover.`
        : input.bunkBuffer != null
            ? ` Buffer: ${input.bunkBuffer} class${input.bunkBuffer === 1 ? '' : 'es'}.`
            : ''

    return {
        type: 'end-session',
        title: `${sessionLabel} updated`,
        body: `${input.subjectName} ${statusLabel}.${attendanceText}${actionText}`,
        tag: `end-session:${slug(input.subjectName)}:${input.sessionNumber ?? 'latest'}`,
        url: input.url,
        metadata: {
            subjectName: input.subjectName,
            status: input.status,
            sessionNumber: input.sessionNumber ?? null,
            percentage: input.percentage ?? null,
            bunkBuffer: input.bunkBuffer ?? null,
            recoveryClasses: input.recoveryClasses ?? null,
        },
    }
}

function resolveNotificationUrl(url: string): string {
    try {
        return new URL(url, window.location.origin).toString()
    } catch {
        return window.location.origin
    }
}

function formatPercent(value: number): string {
    return `${Math.round(value * 10) / 10}%`
}

function slug(value: string): string {
    return value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48)
}
