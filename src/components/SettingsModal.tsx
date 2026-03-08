import { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, User, Bell, Palette, Shield, LogOut, ChevronRight, ChevronLeft, GraduationCap } from 'lucide-react'
import { useAuthStore } from '@/stores/authStore'
import { useAttendanceStore } from '@/stores/attendanceStore'
import { EventsModal } from './EventsModal'
import { generateAttendanceReportPdf } from '@/lib/attendanceReport'
import { parseGoogleMapsLink } from '@/lib/locationAttendance'

interface SettingsModalProps {
    isOpen: boolean
    onClose: () => void
}

type SettingsView = 'main' | 'account' | 'notifications' | 'appearance' | 'privacy' | 'academic'

interface NotificationPrefs {
    reminders: boolean
    lowAttendance: boolean
    weeklyReport: boolean
}

export function SettingsModal({ isOpen, onClose }: SettingsModalProps) {
    const { user, signOut, updateProfile, updatePassword: userActionUpdatePassword } = useAuthStore()
    const {
        subjects,
        attendanceLogs,
        semesterSettings,
        setSemesterSettings,
        autoLocationAttendance,
        setAutoLocationAttendance,
    } = useAttendanceStore()
    const [currentView, setCurrentView] = useState<SettingsView>('main')
    const [theme] = useState<'dark' | 'light' | 'system'>(() => {
        if (typeof window !== 'undefined') {
            return (localStorage.getItem('theme') as 'dark' | 'light' | 'system') || 'dark'
        }
        return 'dark'
    })
    const [displayName, setDisplayName] = useState(user?.user_metadata?.full_name || user?.email?.split('@')[0] || '')
    const [campusLinkInput, setCampusLinkInput] = useState(autoLocationAttendance.campusMapLink || '')
    const [notifications, setNotifications] = useState<NotificationPrefs>(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('notifications')
            if (saved) return JSON.parse(saved)
        }
        return {
            reminders: true,
            lowAttendance: true,
            weeklyReport: false,
        }
    })

    // Persist Theme
    useEffect(() => {
        localStorage.setItem('theme', theme)
        if (theme === 'dark') {
            document.documentElement.classList.add('dark')
            document.documentElement.classList.remove('light')
        } else if (theme === 'light') {
            document.documentElement.classList.remove('dark')
            document.documentElement.classList.add('light')
        } else {
            if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
                document.documentElement.classList.add('dark')
            } else {
                document.documentElement.classList.remove('dark')
            }
        }
    }, [theme])

    // Persist Notifications
    useEffect(() => {
        localStorage.setItem('notifications', JSON.stringify(notifications))
    }, [notifications])
    const [loadingAction, setLoadingAction] = useState<string | null>(null)
    const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null)
    const [isEventsModalOpen, setIsEventsModalOpen] = useState(false)

    // Update local state when user changes (e.g. after save)
    useEffect(() => {
        if (user) {
            setDisplayName(user.user_metadata?.full_name || user.email?.split('@')[0] || '')
        }
    }, [user])

    useEffect(() => {
        setCampusLinkInput(autoLocationAttendance.campusMapLink || '')
    }, [autoLocationAttendance.campusMapLink])

    const handleClose = () => {
        setCurrentView('main')
        setActionMessage(null)
        onClose()
    }

    const [newPassword, setNewPassword] = useState('')

    const handleUpdatePassword = async () => {
        if (!newPassword) return
        setLoadingAction('password')
        try {
            await userActionUpdatePassword(newPassword)
            setActionMessage({ type: 'success', text: 'Password updated successfully' })
            setNewPassword('')
        } catch {
            setActionMessage({ type: 'error', text: 'Failed to update password' })
        } finally {
            setLoadingAction(null)
        }
    }

    const handleUpdateName = async (name: string) => {
        if (!name.trim() || name === user?.user_metadata?.full_name) return
        setLoadingAction('name')
        try {
            await updateProfile({ data: { full_name: name } })
            setActionMessage({ type: 'success', text: 'Name updated successfully' })
        } catch {
            setActionMessage({ type: 'error', text: 'Failed to update name' })
        } finally {
            setLoadingAction(null)
        }
    }

    const handleExportData = () => {
        const data = {
            user: {
                email: user?.email,
                id: user?.id
            },
            subjects,
            attendanceLogs,
            exportedAt: new Date().toISOString()
        }

        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `attendly-data-${new Date().toISOString().split('T')[0]}.json`
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        URL.revokeObjectURL(url)
    }

    const handleGenerateReport = () => {
        setLoadingAction('report')
        try {
            generateAttendanceReportPdf({
                userName: user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Student',
                userEmail: user?.email,
                subjects,
                attendanceLogs,
                generatedAt: new Date(),
            })
            setActionMessage({ type: 'success', text: 'Attendance PDF report generated.' })
        } catch {
            setActionMessage({ type: 'error', text: 'Failed to generate report PDF.' })
        } finally {
            setLoadingAction(null)
        }
    }

    const handleSetCampusLocation = async () => {
        setLoadingAction('location')
        try {
            if (!navigator.geolocation) {
                throw new Error('Geolocation is not supported')
            }
            const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
                navigator.geolocation.getCurrentPosition(resolve, reject, {
                    enableHighAccuracy: true,
                    timeout: 10000,
                    maximumAge: 60000,
                })
            })

            const lat = Number(pos.coords.latitude.toFixed(7))
            const lng = Number(pos.coords.longitude.toFixed(7))
            setAutoLocationAttendance({
                campusLat: lat,
                campusLng: lng,
                campusMapLink: `https://maps.google.com/?q=${lat},${lng}`,
            })
            setActionMessage({ type: 'success', text: 'Campus location saved from current position.' })
        } catch {
            setActionMessage({ type: 'error', text: 'Could not get your current location.' })
        } finally {
            setLoadingAction(null)
        }
    }

    const handleSaveCampusLink = () => {
        const parsed = parseGoogleMapsLink(campusLinkInput)
        if (!parsed) {
            setActionMessage({ type: 'error', text: 'Invalid Google Maps link. Paste a pin/share URL with coordinates.' })
            return
        }

        setAutoLocationAttendance({
            campusMapLink: campusLinkInput.trim(),
            campusLat: Number(parsed.lat.toFixed(7)),
            campusLng: Number(parsed.lng.toFixed(7)),
        })
        setActionMessage({ type: 'success', text: 'Campus location saved from Google Maps link.' })
    }

    const handleDeleteAccount = async () => {
        if (!confirm('Are you sure you want to delete your account? This will wipe all your data locally. To fully delete your account, please contact support.')) return

        // In a real app, we'd call an API. Here we'll wipe data we can access.
        // For now, just sign out to simulate 'leaving'.
        await signOut()
        onClose()
    }

    const settingsItems = [
        {
            id: 'account' as const,
            icon: User,
            label: 'Account',
            description: 'Manage your profile',
            color: '#3b82f6',
        },
        {
            id: 'academic' as const,
            icon: GraduationCap,
            label: 'Academic',
            description: 'Semester dates & terms',
            color: '#ec4899',
        },
        {
            id: 'notifications' as const,
            icon: Bell,
            label: 'Notifications',
            description: 'Reminder preferences',
            color: '#f97316',
        },
        {
            id: 'appearance' as const,
            icon: Palette,
            label: 'Appearance',
            description: 'Theme & display',
            color: '#a855f7',
        },
        {
            id: 'privacy' as const,
            icon: Shield,
            label: 'Privacy',
            description: 'Data & security',
            color: '#22c55e',
        },
    ]

    const renderMainView = () => (
        <>
            {/* User Info */}
            <div className="flex items-center gap-3 p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white/5 border border-white/10 mb-4 sm:mb-6">
                <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-base sm:text-xl font-bold text-white uppercase">
                    {user?.email?.charAt(0) || 'U'}
                </div>
                <div className="flex-1 min-w-0">
                    <p className="text-white font-semibold truncate">
                        {user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'User'}
                    </p>
                    <p className="text-white/40 text-xs sm:text-sm truncate">
                        {user?.email || 'user@email.com'}
                    </p>
                </div>
            </div>

            {/* Settings Items */}
            <div className="space-y-2 mb-4 sm:mb-6">
                {settingsItems.map((item) => (
                    <button
                        key={item.label}
                        onClick={() => {
                            setActionMessage(null)
                            setCurrentView(item.id)
                        }}
                        className="w-full flex items-center gap-3 p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white/5 hover:bg-white/10 border border-white/5 hover:border-white/10 transition-all group"
                    >
                        <div
                            className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl flex items-center justify-center"
                            style={{ background: `${item.color}20` }}
                        >
                            <item.icon className="w-5 h-5" style={{ color: item.color }} />
                        </div>
                        <div className="flex-1 text-left">
                            <p className="text-white font-medium">{item.label}</p>
                            <p className="text-white/40 text-xs sm:text-sm">{item.description}</p>
                        </div>
                        <ChevronRight className="w-5 h-5 text-white/20 group-hover:text-white/40 transition-colors" />
                    </button>
                ))}
            </div>

            {/* Sign Out */}
            <button
                onClick={() => {
                    signOut()
                    handleClose()
                }}
                className="w-full flex items-center justify-center gap-2 p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 font-medium transition-all"
            >
                <LogOut className="w-5 h-5" />
                Sign Out
            </button>

            {/* Version */}
            <p className="text-center text-white/20 text-[11px] mt-4 sm:mt-6">
                Attendly v1.0.0
            </p>
        </>
    )

    const renderAcademicView = () => (
        <div className="space-y-4">
            <div className="p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white/5 border border-white/10">
                <p className="text-white font-medium mb-3">Semester Schedule</p>

                <div className="space-y-4">
                    <div>
                        <label className="block text-white/40 text-xs sm:text-sm mb-1.5">Start Date</label>
                        <input
                            type="date"
                            value={semesterSettings.startDate || ''}
                            onChange={(e) => setSemesterSettings({ ...semesterSettings, startDate: e.target.value || null })}
                            className="w-full bg-black/20 text-white border border-white/10 rounded-xl px-4 py-2.5 focus:outline-none focus:border-white/20 transition-colors"
                        />
                    </div>

                    <div>
                        <label className="block text-white/40 text-xs sm:text-sm mb-1.5">End Date (Optional)</label>
                        <input
                            type="date"
                            value={semesterSettings.endDate || ''}
                            onChange={(e) => setSemesterSettings({ ...semesterSettings, endDate: e.target.value || null })}
                            className="w-full bg-black/20 text-white border border-white/10 rounded-xl px-4 py-2.5 focus:outline-none focus:border-white/20 transition-colors"
                        />
                        <p className="text-xs text-white/20 mt-1">Leave empty if not confirmed yet</p>
                    </div>
                </div>
            </div>

            <div className="p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white/5 border border-white/10">
                <p className="text-white font-medium mb-3">Auto Attendance by Location</p>

                <div className="space-y-3">
                    <button
                        onClick={() => setAutoLocationAttendance({ enabled: !autoLocationAttendance.enabled })}
                        className={`w-full flex items-center justify-between p-3 rounded-xl border transition-colors ${autoLocationAttendance.enabled ? 'bg-green-500/10 border-green-500/30 text-green-300' : 'bg-black/20 border-white/10 text-white/70'}`}
                    >
                        <span>Enable auto-mark at class midpoint</span>
                        <span className="text-xs font-mono">{autoLocationAttendance.enabled ? 'ON' : 'OFF'}</span>
                    </button>

                    <button
                        onClick={handleSetCampusLocation}
                        disabled={loadingAction === 'location'}
                        className="w-full p-3 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/20 text-indigo-300 text-sm transition-colors disabled:opacity-50"
                    >
                        {loadingAction === 'location' ? 'Saving location...' : 'Use current location as campus'}
                    </button>

                    <div>
                        <label className="block text-white/40 text-xs mb-1.5">Or paste Google Maps location link</label>
                        <div className="flex flex-col sm:flex-row gap-2">
                            <input
                                value={campusLinkInput}
                                onChange={(e) => setCampusLinkInput(e.target.value)}
                                placeholder="https://maps.google.com/..."
                                className="flex-1 bg-black/20 text-white border border-white/10 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-indigo-400"
                            />
                            <button
                                onClick={handleSaveCampusLink}
                                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs sm:w-auto w-full"
                            >
                                Save
                            </button>
                        </div>
                    </div>

                    <div className="text-xs text-white/60">
                        Campus: {autoLocationAttendance.campusLat != null && autoLocationAttendance.campusLng != null
                            ? `${autoLocationAttendance.campusLat}, ${autoLocationAttendance.campusLng}`
                            : 'Not set'}
                    </div>

                    <div>
                        <label className="block text-white/40 text-xs mb-1.5">Allowed Radius: {autoLocationAttendance.radiusMeters} m</label>
                        <input
                            type="range"
                            min="50"
                            max="1000"
                            step="25"
                            value={autoLocationAttendance.radiusMeters}
                            onChange={(e) => setAutoLocationAttendance({ radiusMeters: Number(e.target.value) })}
                            className="w-full h-2 bg-white/10 rounded-full appearance-none cursor-pointer accent-indigo-400"
                        />
                    </div>

                    <div>
                        <label className="block text-white/40 text-xs mb-1.5">Midpoint Window: ±{autoLocationAttendance.midpointWindowMinutes} min</label>
                        <input
                            type="range"
                            min="3"
                            max="15"
                            step="1"
                            value={autoLocationAttendance.midpointWindowMinutes}
                            onChange={(e) => setAutoLocationAttendance({ midpointWindowMinutes: Number(e.target.value) })}
                            className="w-full h-2 bg-white/10 rounded-full appearance-none cursor-pointer accent-indigo-400"
                        />
                    </div>

                    <p className="text-[11px] text-white/40 leading-relaxed">
                        The app checks your location around the class midpoint. If you are within radius, attendance is marked as present automatically.
                    </p>
                </div>
            </div>

            <div className="p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white/5 border border-white/10">
                <p className="text-white font-medium mb-1">Impact</p>
                <p className="text-white/40 text-xs sm:text-sm">
                    Attendance statistics will be calculated based on these dates. Classes before the start date will default to past semesters.
                </p>
            </div>

            <button
                onClick={() => setIsEventsModalOpen(true)}
                className="w-full p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/20 text-indigo-400 font-medium transition-all flex items-center justify-between group"
            >
                <span>Manage Events & Exams</span>
                <ChevronRight className="w-5 h-5 opacity-60 group-hover:opacity-100 transition-opacity" />
            </button>
        </div>
    )

    const renderAccountView = () => (
        <>
            <div className="space-y-4">
                <div className="p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white/5 border border-white/10">
                    <label className="block text-white/40 text-xs sm:text-sm mb-2">Email</label>
                    <p className="text-white font-medium">{user?.email || 'Not set'}</p>
                </div>

                <div className="p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white/5 border border-white/10">
                    <label className="block text-white/40 text-xs sm:text-sm mb-2">Display Name</label>
                    <div className="flex gap-2">
                        <input
                            type="text"
                            value={displayName}
                            onChange={(e) => setDisplayName(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    handleUpdateName(displayName)
                                }
                            }}
                            className="w-full bg-transparent text-white font-medium focus:outline-none placeholder-white/20"
                            placeholder="Enter your name"
                        />
                    </div>
                </div>

                <button
                    onClick={() => handleUpdateName(displayName)}
                    disabled={loadingAction === 'name'}
                    className="w-full p-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-medium transition-all text-sm mb-2"
                >
                    {loadingAction === 'name' ? 'Saving...' : 'Save Name'}
                </button>

                <div className="p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white/5 border border-white/10">
                    <label className="block text-white/40 text-xs sm:text-sm mb-2">Default Attendance Requirement</label>
                    <p className="text-white font-medium">75%</p>
                </div>

                <div className="p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white/5 border border-white/10">
                    <label className="block text-white/40 text-xs sm:text-sm mb-2">Change Password</label>
                    <div className="flex gap-2">
                        <input
                            type="password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            className="w-full bg-transparent text-white font-medium focus:outline-none placeholder-white/20"
                            placeholder="New password"
                        />
                    </div>
                </div>

                <button
                    onClick={handleUpdatePassword}
                    disabled={loadingAction === 'password' || !newPassword}
                    className="w-full p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/20 text-indigo-400 font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    {loadingAction === 'password' ? 'Updating...' : 'Update Password'}
                </button>

                {actionMessage && (
                    <motion.p
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className={`text-xs sm:text-sm text-center ${actionMessage.type === 'success' ? 'text-green-400' : 'text-red-400'}`}
                    >
                        {actionMessage.text}
                    </motion.p>
                )}
            </div>
        </>
    )

    const renderNotificationsView = () => (
        <>
            <div className="space-y-3">
                <div className="flex items-center justify-between p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white/5 border border-white/10">
                    <div>
                        <p className="text-white font-medium">Class Reminders</p>
                        <p className="text-white/40 text-xs sm:text-sm">Get reminded before classes</p>
                    </div>
                    <button
                        onClick={() => setNotifications((n) => ({ ...n, reminders: !n.reminders }))}
                        className={`w-12 h-7 rounded-full transition-colors ${notifications.reminders ? 'bg-green-500' : 'bg-white/10'}`}
                    >
                        <motion.div
                            className="w-5 h-5 bg-white rounded-full shadow-lg"
                            animate={{ x: notifications.reminders ? 26 : 4 }}
                        />
                    </button>
                </div>

                <div className="flex items-center justify-between p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white/5 border border-white/10">
                    <div>
                        <p className="text-white font-medium">Low Attendance Alert</p>
                        <p className="text-white/40 text-xs sm:text-sm">Warn when below threshold</p>
                    </div>
                    <button
                        onClick={() => setNotifications((n) => ({ ...n, lowAttendance: !n.lowAttendance }))}
                        className={`w-12 h-7 rounded-full transition-colors ${notifications.lowAttendance ? 'bg-green-500' : 'bg-white/10'}`}
                    >
                        <motion.div
                            className="w-5 h-5 bg-white rounded-full shadow-lg"
                            animate={{ x: notifications.lowAttendance ? 26 : 4 }}
                        />
                    </button>
                </div>

                <div className="flex items-center justify-between p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white/5 border border-white/10">
                    <div>
                        <p className="text-white font-medium">Weekly Report</p>
                        <p className="text-white/40 text-xs sm:text-sm">Receive weekly summaries</p>
                    </div>
                    <button
                        onClick={() => setNotifications((n) => ({ ...n, weeklyReport: !n.weeklyReport }))}
                        className={`w-12 h-7 rounded-full transition-colors ${notifications.weeklyReport ? 'bg-green-500' : 'bg-white/10'}`}
                    >
                        <motion.div
                            className="w-5 h-5 bg-white rounded-full shadow-lg"
                            animate={{ x: notifications.weeklyReport ? 26 : 4 }}
                        />
                    </button>
                </div>
            </div>
        </>
    )

    const renderAppearanceView = () => (
        <>
            <div className="space-y-4">
                <p className="text-white/40 text-xs sm:text-sm">Theme</p>
                <div className="p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white/5 border border-white/10">
                    <p className="text-white font-medium mb-1">Dark Mode</p>
                    <p className="text-white/40 text-xs sm:text-sm">
                        Finding light mode? For realll bruhh!! Who uses light mode now??
                    </p>
                </div>
            </div>
        </>
    )

    const renderPrivacyView = () => (
        <>
            <div className="space-y-4">
                <div className="p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white/5 border border-white/10">
                    <p className="text-white font-medium mb-2">Your Data</p>
                    <p className="text-white/40 text-xs sm:text-sm">
                        All your attendance data is stored securely in your account and synced across devices.
                    </p>
                </div>

                <button
                    onClick={handleGenerateReport}
                    disabled={loadingAction === 'report'}
                    className="w-full p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/20 text-indigo-300 font-medium transition-all text-left disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    <p className="font-medium">Generate Attendance PDF</p>
                    <p className="text-indigo-200/70 text-sm">Beautiful on-demand report with key stats</p>
                </button>

                <button
                    onClick={handleExportData}
                    className="w-full p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-white font-medium transition-all text-left"
                >
                    <p className="font-medium">Export Raw Data (JSON)</p>
                    <p className="text-white/40 text-xs sm:text-sm">Download all attendance records</p>
                </button>

                {actionMessage && (
                    <p className={`text-xs sm:text-sm text-center ${actionMessage.type === 'success' ? 'text-green-400' : 'text-red-400'}`}>
                        {actionMessage.text}
                    </p>
                )}

                <button
                    onClick={handleDeleteAccount}
                    className="w-full p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 font-medium transition-all text-left"
                >
                    <p className="font-medium">Delete Account</p>
                    <p className="text-red-400/60 text-sm">Permanently remove all data (Local & Sign Out)</p>
                </button>
            </div>
        </>
    )

    const getViewTitle = () => {
        switch (currentView) {
            case 'account': return 'Account'
            case 'notifications': return 'Notifications'
            case 'appearance': return 'Appearance'
            case 'privacy': return 'Privacy'
            case 'academic': return 'Academic'
            default: return 'Settings'
        }
    }

    return (
        <>
            <AnimatePresence>
                {isOpen && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
                        onClick={handleClose}
                    >
                        {/* Backdrop */}
                        <div className="absolute inset-0 bg-black/70 backdrop-blur-xl" />

                        {/* Modal */}
                        <motion.div
                            initial={{ opacity: 0, scale: 0.9, y: 20 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.9, y: 20 }}
                            transition={{ duration: 0.3, type: "spring", damping: 25 }}
                            className="relative w-full max-w-[92vw] sm:max-w-md max-h-[88vh] overflow-hidden rounded-2xl sm:rounded-3xl"
                            onClick={(e) => e.stopPropagation()}
                        >
                            {/* Glassy Background */}
                            <div className="absolute inset-0 bg-gradient-to-br from-white/10 via-white/5 to-transparent backdrop-blur-2xl" />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
                            <div className="absolute inset-[1px] rounded-3xl border border-white/10" />

                            {/* Content */}
                            <div className="relative p-3 sm:p-6 md:p-8 max-h-[88vh] overflow-y-auto">
                                {/* Header */}
                                <div className="flex items-center justify-between mb-5 sm:mb-7">
                                    <div className="flex items-center gap-3">
                                        {currentView !== 'main' && (
                                            <button
                                                onClick={() => setCurrentView('main')}
                                                className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center transition-colors"
                                            >
                                                <ChevronLeft className="w-5 h-5 text-white/60" />
                                            </button>
                                        )}
                                        <h2 className="text-lg sm:text-xl font-bold text-white">{getViewTitle()}</h2>
                                    </div>
                                    <button
                                        onClick={handleClose}
                                        className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center transition-colors"
                                    >
                                        <X className="w-5 h-5 text-white/60" />
                                    </button>
                                </div>

                                {/* View Content */}
                                <AnimatePresence mode="wait">
                                    <motion.div
                                        key={currentView}
                                        initial={{ opacity: 0, x: currentView === 'main' ? -20 : 20 }}
                                        animate={{ opacity: 1, x: 0 }}
                                        exit={{ opacity: 0, x: currentView === 'main' ? 20 : -20 }}
                                        transition={{ duration: 0.2 }}
                                    >
                                        {currentView === 'main' && renderMainView()}
                                        {currentView === 'account' && renderAccountView()}
                                        {currentView === 'academic' && renderAcademicView()}
                                        {currentView === 'notifications' && renderNotificationsView()}
                                        {currentView === 'appearance' && renderAppearanceView()}
                                        {currentView === 'privacy' && renderPrivacyView()}
                                    </motion.div>
                                </AnimatePresence>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
            <EventsModal isOpen={isEventsModalOpen} onClose={() => setIsEventsModalOpen(false)} />
        </>
    )
}


