import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import {
    buildClassReminderNotice,
    buildEndSessionNotice,
    buildLowAttendanceNotice,
    buildWeeklyAttendanceNotice,
    getBrowserNotificationPermission,
    requestBrowserNotificationPermission,
    sendBrowserNotification,
    type BrowserNotificationPermission,
    type BrowserNotificationResult,
    type ClassReminderNoticeInput,
    type EndSessionNoticeInput,
    type LowAttendanceNoticeInput,
    type NotificationNotice,
    type NotificationNoticeType,
    type WeeklyAttendanceNoticeInput,
} from '@/lib/notifications'

export interface InAppNotification {
    id: string
    type: NotificationNoticeType
    title: string
    body: string
    createdAt: string
    read: boolean
    url?: string
    metadata?: Record<string, string | number | boolean | null>
}

export interface NotificationPreferences {
    browser: boolean
    inApp: boolean
    classReminders: boolean
    lowAttendance: boolean
    weeklyReport: boolean
    endSession: boolean
}

export interface SendNoticeOptions {
    browser?: boolean
    inApp?: boolean
    force?: boolean
    markRead?: boolean
}

export interface NoticeDeliveryResult {
    inAppDelivered: boolean
    browser: BrowserNotificationResult
    notification: InAppNotification | null
}

interface LegacyNotificationPrefs {
    reminders?: boolean
    lowAttendance?: boolean
    weeklyReport?: boolean
}

interface NotificationState {
    permission: BrowserNotificationPermission
    preferences: NotificationPreferences
    notifications: InAppNotification[]
    maxInAppNotifications: number

    requestPermission: () => Promise<BrowserNotificationPermission>
    refreshPermission: () => BrowserNotificationPermission
    setPreferences: (preferences: Partial<NotificationPreferences>) => void
    hydratePreferencesFromLegacySettings: () => void

    sendNotice: (notice: NotificationNotice, options?: SendNoticeOptions) => Promise<NoticeDeliveryResult>
    sendClassReminderNotice: (input: ClassReminderNoticeInput, options?: SendNoticeOptions) => Promise<NoticeDeliveryResult>
    sendLowAttendanceNotice: (input: LowAttendanceNoticeInput, options?: SendNoticeOptions) => Promise<NoticeDeliveryResult>
    sendWeeklyReportNotice: (input: WeeklyAttendanceNoticeInput, options?: SendNoticeOptions) => Promise<NoticeDeliveryResult>
    sendEndSessionNotice: (input: EndSessionNoticeInput, options?: SendNoticeOptions) => Promise<NoticeDeliveryResult>

    markAsRead: (id: string) => void
    markAllAsRead: () => void
    dismissNotification: (id: string) => void
    clearRead: () => void
    clearNotifications: () => void
    setMaxInAppNotifications: (max: number) => void
}

const MAX_IN_APP_NOTIFICATIONS = 30
const NOTIFICATION_STORAGE_KEY = 'attendly-notification-center'

const defaultPreferences: NotificationPreferences = {
    browser: true,
    inApp: true,
    classReminders: true,
    lowAttendance: true,
    weeklyReport: false,
    endSession: true,
}

export const useNotificationStore = create<NotificationState>()(
    persist(
        (set, get) => ({
            permission: getBrowserNotificationPermission(),
            preferences: defaultPreferences,
            notifications: [],
            maxInAppNotifications: MAX_IN_APP_NOTIFICATIONS,

            requestPermission: async () => {
                const permission = await requestBrowserNotificationPermission()
                set({ permission })
                return permission
            },

            refreshPermission: () => {
                const permission = getBrowserNotificationPermission()
                set({ permission })
                return permission
            },

            setPreferences: (preferences) => {
                set((state) => ({
                    preferences: {
                        ...state.preferences,
                        ...preferences,
                    },
                }))
            },

            hydratePreferencesFromLegacySettings: () => {
                const legacy = readLegacyNotificationPrefs()
                if (!legacy) return

                set((state) => ({
                    preferences: {
                        ...state.preferences,
                        classReminders: legacy.reminders ?? state.preferences.classReminders,
                        lowAttendance: legacy.lowAttendance ?? state.preferences.lowAttendance,
                        weeklyReport: legacy.weeklyReport ?? state.preferences.weeklyReport,
                    },
                }))
            },

            sendNotice: async (notice, options = {}) => {
                const state = get()
                const typeEnabled = options.force || isNoticeTypeEnabled(notice.type, state.preferences)
                const wantsInApp = options.inApp ?? state.preferences.inApp
                const wantsBrowser = options.browser ?? state.preferences.browser
                const permission = getBrowserNotificationPermission()

                if (!typeEnabled) {
                    set({ permission })
                    return {
                        inAppDelivered: false,
                        browser: { delivered: false, permission, reason: 'preferences-disabled' },
                        notification: null,
                    }
                }

                let notification: InAppNotification | null = null
                if (wantsInApp) {
                    notification = createInAppNotification(notice, options.markRead ?? false)
                    set((current) => ({
                        notifications: [notification!, ...current.notifications].slice(0, current.maxInAppNotifications),
                    }))
                }

                const browser: BrowserNotificationResult = wantsBrowser
                    ? sendBrowserNotification(notice)
                    : { delivered: false, permission, reason: 'channel-disabled' }

                set({ permission: browser.permission })

                return {
                    inAppDelivered: Boolean(notification),
                    browser,
                    notification,
                }
            },

            sendClassReminderNotice: (input, options) => {
                return get().sendNotice(buildClassReminderNotice(input), options)
            },

            sendLowAttendanceNotice: (input, options) => {
                return get().sendNotice(buildLowAttendanceNotice(input), options)
            },

            sendWeeklyReportNotice: (input, options) => {
                return get().sendNotice(buildWeeklyAttendanceNotice(input), options)
            },

            sendEndSessionNotice: (input, options) => {
                return get().sendNotice(buildEndSessionNotice(input), options)
            },

            markAsRead: (id) => {
                set((state) => ({
                    notifications: state.notifications.map((notification) =>
                        notification.id === id ? { ...notification, read: true } : notification
                    ),
                }))
            },

            markAllAsRead: () => {
                set((state) => ({
                    notifications: state.notifications.map((notification) => ({
                        ...notification,
                        read: true,
                    })),
                }))
            },

            dismissNotification: (id) => {
                set((state) => ({
                    notifications: state.notifications.filter((notification) => notification.id !== id),
                }))
            },

            clearRead: () => {
                set((state) => ({
                    notifications: state.notifications.filter((notification) => !notification.read),
                }))
            },

            clearNotifications: () => {
                set({ notifications: [] })
            },

            setMaxInAppNotifications: (max) => {
                const maxInAppNotifications = Math.max(1, Math.min(100, Math.floor(max)))
                set((state) => ({
                    maxInAppNotifications,
                    notifications: state.notifications.slice(0, maxInAppNotifications),
                }))
            },
        }),
        {
            name: NOTIFICATION_STORAGE_KEY,
            version: 1,
            partialize: (state) => ({
                preferences: state.preferences,
                notifications: state.notifications,
                maxInAppNotifications: state.maxInAppNotifications,
            }),
        }
    )
)

export const notificationActions = {
    requestPermission: () => useNotificationStore.getState().requestPermission(),
    refreshPermission: () => useNotificationStore.getState().refreshPermission(),
    sendClassReminderNotice: (input: ClassReminderNoticeInput, options?: SendNoticeOptions) =>
        useNotificationStore.getState().sendClassReminderNotice(input, options),
    sendLowAttendanceNotice: (input: LowAttendanceNoticeInput, options?: SendNoticeOptions) =>
        useNotificationStore.getState().sendLowAttendanceNotice(input, options),
    sendWeeklyReportNotice: (input: WeeklyAttendanceNoticeInput, options?: SendNoticeOptions) =>
        useNotificationStore.getState().sendWeeklyReportNotice(input, options),
    sendEndSessionNotice: (input: EndSessionNoticeInput, options?: SendNoticeOptions) =>
        useNotificationStore.getState().sendEndSessionNotice(input, options),
}

function createInAppNotification(notice: NotificationNotice, read: boolean): InAppNotification {
    return {
        id: createNotificationId(),
        type: notice.type,
        title: notice.title,
        body: notice.body,
        createdAt: new Date().toISOString(),
        read,
        url: notice.url,
        metadata: notice.metadata,
    }
}

function isNoticeTypeEnabled(type: NotificationNoticeType, preferences: NotificationPreferences): boolean {
    if (type === 'class-reminder') return preferences.classReminders
    if (type === 'low-attendance') return preferences.lowAttendance
    if (type === 'weekly-summary') return preferences.weeklyReport
    return preferences.endSession
}

function readLegacyNotificationPrefs(): LegacyNotificationPrefs | null {
    if (typeof window === 'undefined') return null

    try {
        const raw = window.localStorage.getItem('notifications')
        return raw ? JSON.parse(raw) as LegacyNotificationPrefs : null
    } catch {
        return null
    }
}

function createNotificationId(): string {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
        return crypto.randomUUID()
    }

    return `notice-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}
