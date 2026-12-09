import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Activity,
  Bell,
  BookOpen,
  Check,
  Clock,
  Copy,
  FolderKanban,
  HelpCircle,
  Home,
  KeyRound,
  LayoutGrid,
  Link2,
  Lock,
  LogIn,
  LogOut,
  Menu,
  PlusCircle,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { getSavedToken, setSavedToken, wbApi } from './api'
import type {
  AccessPermission,
  DashboardPayload,
  RoomPreview,
  RoomSummary,
  RoomType,
  WbUser,
} from './types'
import WhiteboardWorkspace from './WhiteboardWorkspace'
import './whiteboard.css'

type NavSection =
  | 'dashboard'
  | 'create'
  | 'join'
  | 'my_boards'
  | 'recent'
  | 'shared'
  | 'profile'
  | 'help'

type AuthMode = 'login' | 'register' | 'forgot' | 'reset'

const SUBJECT_CATEGORIES = [
  'Mathematics',
  'Physics & Science',
  'English & Writing',
  'Computer Science',
  'Online Tutoring',
  'Team Brainstorming',
  'Diagram & Architecture',
  'Personal Notes',
]

const AVATAR_COLORS = [
  '#4338ca',
  '#0f766e',
  '#b45309',
  '#be123c',
  '#7c3aed',
  '#0369a1',
  '#15803d',
  '#c2410c',
]

function extractJoinCodeFromPath(): string | null {
  const m = window.location.pathname.match(/^\/join\/([^/?#]+)/i)
  return m ? decodeURIComponent(m[1]).trim().toUpperCase() : null
}

function normalizeCodeOrLink(input: string): string {
  const trimmed = input.trim()
  const match = trimmed.match(/\/join\/([A-Za-z0-9-]+)/i)
  if (match) return match[1].toUpperCase()
  return trimmed.toUpperCase()
}

function formatRelative(iso: string) {
  try {
    const diffMs = Date.now() - new Date(iso).getTime()
    const mins = Math.floor(diffMs / 60000)
    if (mins < 1) return 'Just now'
    if (mins < 60) return `${mins}m ago`
    const hrs = Math.floor(mins / 60)
    if (hrs < 24) return `${hrs}h ago`
    return new Date(iso).toLocaleDateString()
  } catch {
    return ''
  }
}

export default function WhiteboardPlatform() {
  const [booting, setBooting] = useState(true)
  const [user, setUser] = useState<WbUser | null>(null)
  const [authMode, setAuthMode] = useState<AuthMode>('login')
  const [authError, setAuthError] = useState<string | null>(null)
  const [authInfo, setAuthInfo] = useState<string | null>(null)
  const [authBusy, setAuthBusy] = useState(false)

  // Auth form fields
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [resetCode, setResetCode] = useState('')
  const [verificationHint, setVerificationHint] = useState<string | null>(null)

  // App navigation & active whiteboard room
  const [section, setSection] = useState<NavSection>('dashboard')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [showNotifMenu, setShowNotifMenu] = useState(false)
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null)
  const [dashLoading, setDashLoading] = useState(false)
  const [activeSession, setActiveSession] = useState<{
    roomId: string
    roomCode: string
    guestToken?: string | null
  } | null>(null)
  const [bannerNotice, setBannerNotice] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<RoomSummary | null>(null)

  // Direct /join/:code state (works both for signed-in users and guests)
  const [directJoinCode, setDirectJoinCode] = useState<string | null>(() => extractJoinCodeFromPath())
  const [guestJoinMode, setGuestJoinMode] = useState<boolean>(() => Boolean(extractJoinCodeFromPath()))

  // Dashboard inline quick join
  const [quickJoinInput, setQuickJoinInput] = useState('')

  // Create Room Form state
  const [roomName, setRoomName] = useState('')
  const [roomDesc, setRoomDesc] = useState('')
  const [roomSubject, setRoomSubject] = useState('Mathematics')
  const [roomType, setRoomType] = useState<RoomType>('code')
  const [roomPermission, setRoomPermission] = useState<AccessPermission>('draw')
  const [editingEnabled, setEditingEnabled] = useState(true)
  const [guestAccessEnabled, setGuestAccessEnabled] = useState(true)
  const [autoSaveHistory, setAutoSaveHistory] = useState(true)
  const [roomPassword, setRoomPassword] = useState('')
  const [roomExpiresAt, setRoomExpiresAt] = useState('')
  const [createBusy, setCreateBusy] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  // Join Room Form state
  const [joinInput, setJoinInput] = useState(() => extractJoinCodeFromPath() || '')
  const [joinPassword, setJoinPassword] = useState('')
  const [guestName, setGuestName] = useState('')
  const [joinPreview, setJoinPreview] = useState<RoomPreview | null>(null)
  const [joinLookupBusy, setJoinLookupBusy] = useState(false)
  const [joinBusy, setJoinBusy] = useState(false)
  const [joinError, setJoinError] = useState<string | null>(null)

  // Profile Form state
  const [profileName, setProfileName] = useState('')
  const [profileBio, setProfileBio] = useState('')
  const [profileColor, setProfileColor] = useState('#4338ca')
  const [verifyCodeInput, setVerifyCodeInput] = useState('')
  const [profileBusy, setProfileBusy] = useState(false)
  const [profileMsg, setProfileMsg] = useState<string | null>(null)

  const refreshDashboard = useCallback(async () => {
    setDashLoading(true)
    try {
      const data = await wbApi.getDashboard()
      setDashboard(data)
    } catch {
      // handled gracefully
    } finally {
      setDashLoading(false)
    }
  }, [])

  // Boot session
  useEffect(() => {
    let active = true
    const init = async () => {
      const token = getSavedToken()
      if (token) {
        try {
          const { user: me } = await wbApi.me()
          if (!active) return
          setUser(me)
          setProfileName(me.fullName)
          setProfileBio(me.bio || '')
          setProfileColor(me.avatarColor || '#4338ca')
          await refreshDashboard()
        } catch {
          setSavedToken(null)
        }
      }
      if (active) setBooting(false)
    }
    init()
    return () => {
      active = false
    }
  }, [refreshDashboard])

  const handleLookupRoom = useCallback(async (rawInput: string) => {
    const clean = normalizeCodeOrLink(rawInput)
    if (!clean || clean.length < 4) {
      setJoinPreview(null)
      return
    }
    setJoinLookupBusy(true)
    setJoinError(null)
    try {
      const { preview } = await wbApi.lookupRoom(clean)
      setJoinPreview(preview)
    } catch (err) {
      setJoinPreview(null)
      setJoinError(err instanceof Error ? err.message : 'Room not found.')
    } finally {
      setJoinLookupBusy(false)
    }
  }, [])

  // Auto-lookup when arriving via /join/:code
  useEffect(() => {
    if (directJoinCode) {
      setSection('join')
      setJoinInput(directJoinCode)
      handleLookupRoom(directJoinCode)
    }
  }, [directJoinCode, handleLookupRoom])

  const unreadNotifications = useMemo(
    () => (dashboard?.notifications || []).filter((n) => !n.isRead).length,
    [dashboard],
  )

  const showNotice = (msg: string) => {
    setBannerNotice(msg)
    window.setTimeout(() => {
      setBannerNotice((cur) => (cur === msg ? null : cur))
    }, 4000)
  }

  const copyToClipboard = async (text: string, id: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(id)
      showNotice(label)
      window.setTimeout(() => setCopiedId(null), 1800)
    } catch {
      showNotice('Copy failed — please copy the code manually.')
    }
  }

  // Auth handlers
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault()
    setAuthError(null)
    setAuthInfo(null)
    if (password !== confirmPassword) {
      setAuthError('Passwords do not match.')
      return
    }
    if (password.length < 6) {
      setAuthError('Password must be at least 6 characters.')
      return
    }
    setAuthBusy(true)
    try {
      const res = await wbApi.register({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
      })
      setSavedToken(res.token)
      setUser(res.user)
      setProfileName(res.user.fullName)
      setProfileBio(res.user.bio || '')
      setProfileColor(res.user.avatarColor || '#4338ca')
      if (res.verificationCodeHint) {
        setVerificationHint(res.verificationCodeHint)
        showNotice(
          `Account created! Email verification code: ${res.verificationCodeHint} (enter in Profile & Settings).`,
        )
      }
      setGuestJoinMode(false)
      await refreshDashboard()
      if (directJoinCode) setSection('join')
      else setSection('dashboard')
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Registration failed.')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setAuthError(null)
    setAuthInfo(null)
    setAuthBusy(true)
    try {
      const res = await wbApi.login({ email: email.trim(), password })
      setSavedToken(res.token)
      setUser(res.user)
      setProfileName(res.user.fullName)
      setProfileBio(res.user.bio || '')
      setProfileColor(res.user.avatarColor || '#4338ca')
      setGuestJoinMode(false)
      await refreshDashboard()
      if (directJoinCode) setSection('join')
      else setSection('dashboard')
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleGoogleSignIn = async () => {
    setAuthError(null)
    if (!supabase) {
      setAuthInfo(
        'Google Sign-In requires VITE_SUPABASE_URL & VITE_SUPABASE_PUBLISHABLE_KEY with Google OAuth enabled in Supabase. Use Email & Password below to sign in right now.',
      )
      return
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    })
    if (error) setAuthError(error.message)
  }

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setAuthError(null)
    setAuthBusy(true)
    try {
      const res = await wbApi.forgotPassword(email.trim())
      setAuthInfo(
        res.resetCodePreview
          ? `${res.message} Dev preview reset code: ${res.resetCodePreview}`
          : res.message,
      )
      if (res.resetCodePreview) setResetCode(res.resetCodePreview)
      setAuthMode('reset')
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not start password reset.')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setAuthError(null)
    if (password.length < 6) {
      setAuthError('New password must be at least 6 characters.')
      return
    }
    setAuthBusy(true)
    try {
      const res = await wbApi.resetPassword({
        email: email.trim(),
        code: resetCode.trim(),
        newPassword: password,
      })
      setAuthInfo(res.message)
      setPassword('')
      setResetCode('')
      setAuthMode('login')
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Password reset failed.')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleLogout = async () => {
    try {
      await wbApi.logout()
    } catch {
      // ignore
    }
    setSavedToken(null)
    setUser(null)
    setDashboard(null)
    setActiveSession(null)
    setSection('dashboard')
    setMobileNavOpen(false)
  }

  // Create Room handler
  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault()
    setCreateError(null)
    if (!roomName.trim()) {
      setCreateError('Please enter a room name.')
      return
    }
    setCreateBusy(true)
    try {
      const { room } = await wbApi.createRoom({
        name: roomName.trim(),
        description: roomDesc.trim(),
        subjectCategory: roomSubject,
        roomType,
        defaultPermission: roomPermission,
        editingEnabled,
        guestAccessEnabled,
        autoSaveHistory,
        password: roomPassword.trim() || undefined,
        expiresAt: roomExpiresAt ? new Date(roomExpiresAt).toISOString() : undefined,
      })
      setRoomName('')
      setRoomDesc('')
      setRoomPassword('')
      setRoomExpiresAt('')
      window.history.replaceState(null, '', `/join/${room.roomCode}`)
      setActiveSession({ roomId: room.id, roomCode: room.roomCode })
      refreshDashboard()
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not create room.')
    } finally {
      setCreateBusy(false)
    }
  }

  // Join Room handler
  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault()
    setJoinError(null)
    const code = normalizeCodeOrLink(joinInput)
    if (!code) {
      setJoinError('Enter a room code or paste an invitation link.')
      return
    }
    if (!user && !guestName.trim()) {
      setJoinError('Please enter your display name to join as a guest, or sign in.')
      return
    }
    setJoinBusy(true)
    try {
      const res = await wbApi.joinRoom({
        roomCode: code,
        password: joinPassword.trim() || undefined,
        guestName: !user ? guestName.trim() : undefined,
      })
      window.history.replaceState(null, '', `/join/${res.room.roomCode}`)
      setActiveSession({
        roomId: res.room.id,
        roomCode: res.room.roomCode,
        guestToken: res.guestToken || null,
      })
      if (user) refreshDashboard()
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Unable to join room.')
    } finally {
      setJoinBusy(false)
    }
  }

  const handleOpenExistingRoom = async (room: RoomSummary) => {
    try {
      if (room.ownerId !== user?.id) {
        await wbApi.joinRoom({ roomCode: room.roomCode })
      }
      window.history.replaceState(null, '', `/join/${room.roomCode}`)
      setActiveSession({ roomId: room.id, roomCode: room.roomCode })
    } catch (err) {
      // If password-protected, route to Join Room pre-filled
      setJoinInput(room.roomCode)
      setSection('join')
      handleLookupRoom(room.roomCode)
      setJoinError(err instanceof Error ? err.message : 'Confirm access to join this room.')
    }
  }

  const handleDeleteRoomConfirmed = async () => {
    if (!deleteTarget) return
    try {
      await wbApi.deleteRoom(deleteTarget.id)
      showNotice(`Deleted "${deleteTarget.name}".`)
      setDeleteTarget(null)
      refreshDashboard()
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Could not delete room.')
    }
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    setProfileBusy(true)
    setProfileMsg(null)
    try {
      const { user: updated } = await wbApi.updateProfile({
        fullName: profileName.trim(),
        bio: profileBio.trim(),
        avatarColor: profileColor,
      })
      setUser(updated)
      setProfileMsg('Profile saved successfully.')
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : 'Failed to update profile.')
    } finally {
      setProfileBusy(false)
    }
  }

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!verifyCodeInput.trim()) return
    setProfileBusy(true)
    setProfileMsg(null)
    try {
      const { user: updated } = await wbApi.verifyEmail(verifyCodeInput.trim())
      setUser(updated)
      setVerifyCodeInput('')
      setVerificationHint(null)
      setProfileMsg('Email address verified!')
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : 'Invalid verification code.')
    } finally {
      setProfileBusy(false)
    }
  }

  // Active live Whiteboard Workspace view
  if (activeSession) {
    return (
      <WhiteboardWorkspace
        roomId={activeSession.roomId}
        guestToken={activeSession.guestToken}
        currentUser={user}
        onExit={(notice) => {
          setActiveSession(null)
          setDirectJoinCode(null)
          window.history.replaceState(null, '', '/')
          if (notice) showNotice(notice)
          if (user) refreshDashboard()
        }}
      />
    )
  }

  if (booting) {
    return (
      <div className="wb-fullscreen-state">
        <div className="wb-state-card">
          <h2>SYNAPTYL Whiteboard</h2>
          <p>Loading your collaborative workspace…</p>
        </div>
      </div>
    )
  }

  // Unauthenticated view: Auth screen OR Guest Join screen when arriving via /join/:code
  if (!user) {
    return (
      <div className="wb-auth-shell">
        <header className="wb-auth-topbar">
          <a href="/" className="brand wb-brand">
            <span className="wb-brand-mark">S</span>
            <span>SYNAPTYL Whiteboard</span>
          </a>
          <div className="wb-auth-top-actions">
            <button
              type="button"
              className={`wb-btn ${guestJoinMode ? 'wb-btn-primary' : 'wb-btn-secondary'}`}
              onClick={() => setGuestJoinMode((v) => !v)}
            >
              {guestJoinMode ? 'Sign In / Register' : 'Join Room with Code'}
            </button>
            <a href="/k12" className="wb-btn wb-btn-ghost">
              K–12 Learning Hub
            </a>
          </div>
        </header>

        <main className="wb-auth-main">
          <section className="wb-auth-intro">
            <span className="wb-eyebrow">REAL-TIME COLLABORATIVE WHITEBOARD</span>
            <h1>Teach, sketch, solve math, and brainstorm together in real time.</h1>
            <p>
              Create a virtual whiteboard room in seconds, share a unique room code or direct join
              link, and collaborate live with multi-page boards, math instruments, PDF imports, and
              automatic saving.
            </p>
            <div className="wb-auth-pillars">
              <div className="wb-pillar">
                <strong>Unique Room Codes</strong>
                <span>Unpredictable codes like MATH-7K9P4 with one-click shareable links.</span>
              </div>
              <div className="wb-pillar">
                <strong>20 Drawing & 10 Math Tools</strong>
                <span>Ruler, protractor, compass, graph plotter, equations, and PDF pages.</span>
              </div>
              <div className="wb-pillar">
                <strong>Live Sync & Owner Control</strong>
                <span>Live cursors, instant role switching, room lock, and version snapshots.</span>
              </div>
            </div>
          </section>

          <section className="wb-auth-card">
            {guestJoinMode ? (
              <form onSubmit={handleJoinRoom} className="wb-form-stack">
                <h2>Join a Live Whiteboard</h2>
                <p className="wb-muted-small">
                  Enter a room code or paste an invitation link to preview the room and join live.
                </p>

                <label className="wb-field">
                  <span>Room Code or Invitation Link</span>
                  <div className="wb-input-with-btn">
                    <input
                      type="text"
                      required
                      placeholder="e.g. MATH-7K9P4 or https://…/join/MATH-7K9P4"
                      value={joinInput}
                      onChange={(e) => setJoinInput(e.target.value)}
                      onBlur={() => handleLookupRoom(joinInput)}
                    />
                    <button
                      type="button"
                      className="wb-btn wb-btn-secondary"
                      disabled={joinLookupBusy}
                      onClick={() => handleLookupRoom(joinInput)}
                    >
                      <Search size={14} /> Check
                    </button>
                  </div>
                </label>

                {joinPreview && (
                  <div className="wb-preview-box">
                    <div className="wb-preview-head">
                      <strong>{joinPreview.name}</strong>
                      <span className="wb-tag">{joinPreview.subjectCategory}</span>
                    </div>
                    <p className="wb-muted-small">
                      Host: <strong>{joinPreview.ownerName}</strong> · {joinPreview.liveCount} online ·{' '}
                      {joinPreview.defaultPermission === 'view' ? 'View Only' : 'Interactive'}
                    </p>
                    {!joinPreview.guestAccessEnabled && (
                      <p className="wb-field-error">
                        This room requires a registered account. Please sign in to join.
                      </p>
                    )}
                  </div>
                )}

                <label className="wb-field">
                  <span>Your Display Name (Guest)</span>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Alex Rivera"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                  />
                </label>

                {(joinPreview?.hasPassword || joinPassword) && (
                  <label className="wb-field">
                    <span>Room Password</span>
                    <input
                      type="password"
                      placeholder="Enter room password"
                      value={joinPassword}
                      onChange={(e) => setJoinPassword(e.target.value)}
                    />
                  </label>
                )}

                {joinError && <p className="wb-field-error">{joinError}</p>}

                <button
                  type="submit"
                  className="wb-btn wb-btn-primary wb-btn-full"
                  disabled={joinBusy || (joinPreview !== null && !joinPreview.guestAccessEnabled)}
                >
                  <LogIn size={16} /> {joinBusy ? 'Joining Room…' : 'Join Live Whiteboard'}
                </button>

                <button
                  type="button"
                  className="wb-link-btn"
                  onClick={() => setGuestJoinMode(false)}
                >
                  Have an account or want to host rooms? Sign in or Register
                </button>
              </form>
            ) : (
              <div className="wb-form-stack">
                <div className="wb-auth-tabs">
                  <button
                    type="button"
                    className={authMode === 'login' ? 'is-active' : ''}
                    onClick={() => {
                      setAuthMode('login')
                      setAuthError(null)
                    }}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    className={authMode === 'register' ? 'is-active' : ''}
                    onClick={() => {
                      setAuthMode('register')
                      setAuthError(null)
                    }}
                  >
                    Create Account
                  </button>
                </div>

                {authMode === 'login' && (
                  <form onSubmit={handleLogin} className="wb-form-stack">
                    <label className="wb-field">
                      <span>Email Address</span>
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        placeholder="teacher@school.edu"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </label>
                    <label className="wb-field">
                      <span>Password</span>
                      <input
                        type="password"
                        required
                        autoComplete="current-password"
                        placeholder="Enter your password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </label>
                    {authError && <p className="wb-field-error">{authError}</p>}
                    {authInfo && <p className="wb-field-info">{authInfo}</p>}
                    <button type="submit" className="wb-btn wb-btn-primary wb-btn-full" disabled={authBusy}>
                      <LogIn size={16} /> {authBusy ? 'Signing In…' : 'Sign In'}
                    </button>
                    <button
                      type="button"
                      className="wb-btn wb-btn-secondary wb-btn-full"
                      onClick={handleGoogleSignIn}
                    >
                      Continue with Google
                    </button>
                    <button
                      type="button"
                      className="wb-link-btn"
                      onClick={() => {
                        setAuthMode('forgot')
                        setAuthError(null)
                        setAuthInfo(null)
                      }}
                    >
                      Forgot your password?
                    </button>
                  </form>
                )}

                {authMode === 'register' && (
                  <form onSubmit={handleRegister} className="wb-form-stack">
                    <label className="wb-field">
                      <span>Full Name</span>
                      <input
                        type="text"
                        required
                        placeholder="Dr. Maya Lin"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                      />
                    </label>
                    <label className="wb-field">
                      <span>Email Address</span>
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        placeholder="maya@school.edu"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </label>
                    <label className="wb-field">
                      <span>Password (min 6 characters)</span>
                      <input
                        type="password"
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </label>
                    <label className="wb-field">
                      <span>Confirm Password</span>
                      <input
                        type="password"
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                      />
                    </label>
                    {authError && <p className="wb-field-error">{authError}</p>}
                    {authInfo && <p className="wb-field-info">{authInfo}</p>}
                    <button type="submit" className="wb-btn wb-btn-primary wb-btn-full" disabled={authBusy}>
                      <UserPlus size={16} /> {authBusy ? 'Creating Account…' : 'Create Free Account'}
                    </button>
                    <button
                      type="button"
                      className="wb-btn wb-btn-secondary wb-btn-full"
                      onClick={handleGoogleSignIn}
                    >
                      Sign Up with Google
                    </button>
                  </form>
                )}

                {authMode === 'forgot' && (
                  <form onSubmit={handleForgotPassword} className="wb-form-stack">
                    <h3>Reset Your Password</h3>
                    <p className="wb-muted-small">
                      Enter the email address associated with your account to receive a reset code.
                    </p>
                    <label className="wb-field">
                      <span>Email Address</span>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </label>
                    {authError && <p className="wb-field-error">{authError}</p>}
                    {authInfo && <p className="wb-field-info">{authInfo}</p>}
                    <button type="submit" className="wb-btn wb-btn-primary wb-btn-full" disabled={authBusy}>
                      <KeyRound size={15} /> Send Reset Code
                    </button>
                    <button type="button" className="wb-link-btn" onClick={() => setAuthMode('login')}>
                      Back to Sign In
                    </button>
                  </form>
                )}

                {authMode === 'reset' && (
                  <form onSubmit={handleResetPassword} className="wb-form-stack">
                    <h3>Enter Reset Code</h3>
                    {authInfo && <p className="wb-field-info">{authInfo}</p>}
                    <label className="wb-field">
                      <span>6-Digit Reset Code</span>
                      <input
                        type="text"
                        required
                        value={resetCode}
                        onChange={(e) => setResetCode(e.target.value)}
                      />
                    </label>
                    <label className="wb-field">
                      <span>New Password</span>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </label>
                    {authError && <p className="wb-field-error">{authError}</p>}
                    <button type="submit" className="wb-btn wb-btn-primary wb-btn-full" disabled={authBusy}>
                      Update Password
                    </button>
                    <button type="button" className="wb-link-btn" onClick={() => setAuthMode('login')}>
                      Back to Sign In
                    </button>
                  </form>
                )}
              </div>
            )}
          </section>
        </main>
      </div>
    )
  }

  // Reusable Room Card
  const renderRoomCard = (room: RoomSummary) => {
    const inviteUrl = `${window.location.origin}/join/${room.roomCode}`
    const owned = room.ownerId === user.id
    return (
      <article key={room.id} className="wb-room-card">
        <div className="wb-room-card-top">
          <div>
            <h3>{room.name}</h3>
            <p className="wb-room-card-meta">
              <span>{room.subjectCategory}</span>
              <span>·</span>
              <span>Host: {room.ownerName}</span>
            </p>
          </div>
          <div className="wb-room-card-badges">
            {room.liveCount > 0 && <span className="wb-live-pill">{room.liveCount} live</span>}
            {room.hasPassword && (
              <span className="wb-tag" title="Password protected">
                <Lock size={11} />
              </span>
            )}
            <span className="wb-tag">{room.roomType}</span>
          </div>
        </div>

        {room.description && <p className="wb-room-card-desc">{room.description}</p>}

        <div className="wb-room-card-code-row">
          <code className="wb-code-chip">{room.roomCode}</code>
          <button
            type="button"
            className="wb-chip-btn"
            onClick={() => copyToClipboard(room.roomCode, `${room.id}-code`, `Copied code ${room.roomCode}`)}
          >
            {copiedId === `${room.id}-code` ? <Check size={13} /> : <Copy size={13} />} Code
          </button>
          <button
            type="button"
            className="wb-chip-btn"
            onClick={() => copyToClipboard(inviteUrl, `${room.id}-link`, 'Copied shareable join link')}
          >
            {copiedId === `${room.id}-link` ? <Check size={13} /> : <Link2 size={13} />} Link
          </button>
        </div>

        <div className="wb-room-card-stats">
          <span>{room.pageCount} pages</span>
          <span>{room.objectCount} items</span>
          <span>Saved {formatRelative(room.lastSavedAt)}</span>
        </div>

        <div className="wb-room-card-actions">
          <button
            type="button"
            className="wb-btn wb-btn-primary"
            onClick={() => handleOpenExistingRoom(room)}
          >
            Open Whiteboard
          </button>
          {owned && (
            <button
              type="button"
              className="wb-icon-btn wb-icon-danger"
              title="Delete Room"
              onClick={() => setDeleteTarget(room)}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </article>
    )
  }

  const navItems: Array<{ id: NavSection; label: string; icon: typeof Home }> = [
    { id: 'dashboard', label: 'Home / Dashboard', icon: Home },
    { id: 'create', label: 'Create Room', icon: PlusCircle },
    { id: 'join', label: 'Join Room', icon: LogIn },
    { id: 'my_boards', label: 'My Whiteboards', icon: FolderKanban },
    { id: 'recent', label: 'Recent Rooms', icon: Clock },
    { id: 'shared', label: 'Shared With Me', icon: Share2 },
    { id: 'profile', label: 'Profile & Settings', icon: Settings },
    { id: 'help', label: 'Help & Support', icon: HelpCircle },
  ]

  return (
    <div className="wb-app-shell">
      {/* Top Navigation Bar */}
      <header className="wb-topbar">
        <div className="wb-topbar-left">
          <button
            type="button"
            className="wb-icon-btn wb-mobile-menu-btn"
            aria-label="Toggle Menu"
            onClick={() => setMobileNavOpen((v) => !v)}
          >
            <Menu size={20} />
          </button>
          <a
            href="/"
            className="brand wb-brand"
            onClick={(e) => {
              e.preventDefault()
              setSection('dashboard')
            }}
          >
            <span className="wb-brand-mark">S</span>
            <span>SYNAPTYL Whiteboard</span>
          </a>
        </div>

        <nav className="wb-topbar-nav" aria-label="Quick Navigation">
          <button
            type="button"
            className={section === 'dashboard' ? 'is-active' : ''}
            onClick={() => setSection('dashboard')}
          >
            Dashboard
          </button>
          <button
            type="button"
            className={section === 'my_boards' ? 'is-active' : ''}
            onClick={() => setSection('my_boards')}
          >
            My Rooms
          </button>
          <button
            type="button"
            className={section === 'shared' ? 'is-active' : ''}
            onClick={() => setSection('shared')}
          >
            Shared Rooms
          </button>
          <button
            type="button"
            className={section === 'profile' ? 'is-active' : ''}
            onClick={() => setSection('profile')}
          >
            Profile
          </button>
        </nav>

        <div className="wb-topbar-right">
          <div className="wb-notif-wrap">
            <button
              type="button"
              className="wb-icon-btn"
              aria-label="Notifications"
              onClick={() => setShowNotifMenu((v) => !v)}
            >
              <Bell size={18} />
              {unreadNotifications > 0 && (
                <span className="wb-notif-badge">{unreadNotifications}</span>
              )}
            </button>
            {showNotifMenu && (
              <div className="wb-notif-popover">
                <div className="wb-notif-head">
                  <strong>Notifications</strong>
                  <button
                    type="button"
                    className="wb-link-btn"
                    onClick={async () => {
                      await wbApi.markAllNotificationsRead()
                      refreshDashboard()
                    }}
                  >
                    Mark all read
                  </button>
                </div>
                {(dashboard?.notifications || []).length === 0 ? (
                  <p className="wb-muted-small wb-notif-empty">No notifications yet.</p>
                ) : (
                  <ul className="wb-notif-list">
                    {(dashboard?.notifications || []).slice(0, 8).map((n) => (
                      <li key={n.id} className={n.isRead ? '' : 'is-unread'}>
                        <strong>{n.title}</strong>
                        <p>{n.body}</p>
                        <span>{formatRelative(n.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            className="wb-user-chip"
            onClick={() => setSection('profile')}
          >
            <span className="wb-avatar-dot" style={{ backgroundColor: user.avatarColor }}>
              {user.fullName.slice(0, 1).toUpperCase()}
            </span>
            <span className="wb-user-chip-name">{user.fullName}</span>
          </button>
        </div>
      </header>

      <div className="wb-body-layout">
        {/* 9-Item Main Left Sidebar Navigation */}
        <aside className={`wb-sidebar ${mobileNavOpen ? 'is-open' : ''}`} aria-label="Main Menu">
          <nav className="wb-sidebar-nav">
            {navItems.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`wb-nav-item ${section === item.id ? 'is-active' : ''}`}
                  onClick={() => {
                    setSection(item.id)
                    setMobileNavOpen(false)
                  }}
                >
                  <Icon size={17} />
                  <span>{item.label}</span>
                </button>
              )
            })}
            <button type="button" className="wb-nav-item wb-nav-logout" onClick={handleLogout}>
              <LogOut size={17} />
              <span>Logout</span>
            </button>
          </nav>

          <div className="wb-sidebar-footer">
            <a href="/k12" className="wb-k12-switch">
              <BookOpen size={15} />
              <span>SYNAPTYL K–12 Hub</span>
            </a>
          </div>
        </aside>

        {/* Main Content Workspace */}
        <main className="wb-main-content">
          {bannerNotice && (
            <div className="wb-notice-bar">
              <span>{bannerNotice}</span>
              <button type="button" onClick={() => setBannerNotice(null)}>
                <X size={14} />
              </button>
            </div>
          )}

          {/* 1. HOME / DASHBOARD */}
          {section === 'dashboard' && (
            <div className="wb-page-stack">
              <div className="wb-welcome-banner">
                <div>
                  <span className="wb-eyebrow">COLLABORATIVE WHITEBOARD WORKSPACE</span>
                  <h1>Welcome back! What would you like to create today?</h1>
                  <p>
                    Signed in as <strong>{user.fullName}</strong> ({user.email})
                    {!user.emailVerified && ' · Verify your email in Profile & Settings'}
                  </p>
                </div>
              </div>

              {/* Primary Two-Card Hero Action Grid */}
              <div className="wb-primary-cards">
                <section className="wb-action-card wb-action-create">
                  <div className="wb-action-icon">
                    <PlusCircle size={26} />
                  </div>
                  <h2>CREATE A WHITEBOARD</h2>
                  <p>
                    Launch a new live collaborative room with an unpredictable room code, shareable
                    join URL, math tools, and automatic saving.
                  </p>
                  <button
                    type="button"
                    className="wb-btn wb-btn-primary"
                    onClick={() => setSection('create')}
                  >
                    Create Room
                  </button>
                </section>

                <section className="wb-action-card wb-action-join">
                  <div className="wb-action-icon wb-action-icon-teal">
                    <LogIn size={26} />
                  </div>
                  <h2>JOIN A WHITEBOARD</h2>
                  <p>
                    Enter an existing room code or paste a shareable invitation link to collaborate
                    in real time with your host and team.
                  </p>
                  <form
                    className="wb-quick-join-form"
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (!quickJoinInput.trim()) {
                        setSection('join')
                        return
                      }
                      const clean = normalizeCodeOrLink(quickJoinInput)
                      setJoinInput(clean)
                      setSection('join')
                      handleLookupRoom(clean)
                    }}
                  >
                    <input
                      type="text"
                      placeholder="Enter Room Code (e.g. MATH-7K9P4)"
                      value={quickJoinInput}
                      onChange={(e) => setQuickJoinInput(e.target.value)}
                    />
                    <button type="submit" className="wb-btn wb-btn-primary">
                      Join Room
                    </button>
                  </form>
                </section>
              </div>

              {/* Dashboard Room Sections */}
              <section className="wb-section-block">
                <div className="wb-section-head">
                  <h2>
                    <Clock size={18} /> Recently Opened Rooms
                  </h2>
                  <button type="button" className="wb-link-btn" onClick={() => setSection('recent')}>
                    View all
                  </button>
                </div>
                {dashLoading && !dashboard ? (
                  <p className="wb-muted-small">Loading your rooms…</p>
                ) : (dashboard?.recentRooms || []).length === 0 ? (
                  <div className="wb-empty-state">
                    No rooms opened yet. Create your first whiteboard or join one with a room code.
                  </div>
                ) : (
                  <div className="wb-room-grid">
                    {(dashboard?.recentRooms || []).slice(0, 6).map(renderRoomCard)}
                  </div>
                )}
              </section>

              <section className="wb-section-block">
                <div className="wb-section-head">
                  <h2>
                    <FolderKanban size={18} /> My Created Rooms
                  </h2>
                  <button type="button" className="wb-link-btn" onClick={() => setSection('my_boards')}>
                    Manage all ({dashboard?.myRooms.length || 0})
                  </button>
                </div>
                {(dashboard?.myRooms || []).length === 0 ? (
                  <div className="wb-empty-state">
                    You have not created a whiteboard room yet. Click <strong>Create Room</strong>{' '}
                    above to generate your first shareable code.
                  </div>
                ) : (
                  <div className="wb-room-grid">
                    {(dashboard?.myRooms || []).slice(0, 6).map(renderRoomCard)}
                  </div>
                )}
              </section>

              <section className="wb-section-block">
                <div className="wb-section-head">
                  <h2>
                    <Users size={18} /> Rooms Shared With Me
                  </h2>
                </div>
                {(dashboard?.sharedRooms || []).length === 0 ? (
                  <div className="wb-empty-state">
                    Rooms you join via code or email invitation will appear here.
                  </div>
                ) : (
                  <div className="wb-room-grid">
                    {(dashboard?.sharedRooms || []).slice(0, 6).map(renderRoomCard)}
                  </div>
                )}
              </section>

              <div className="wb-two-col-bottom">
                <section className="wb-section-block">
                  <div className="wb-section-head">
                    <h2>
                      <LayoutGrid size={18} /> Saved Whiteboards
                    </h2>
                  </div>
                  {(dashboard?.savedWhiteboards || []).length === 0 ? (
                    <div className="wb-empty-state">
                      Every whiteboard automatically saves as you draw and can be reopened anytime.
                    </div>
                  ) : (
                    <ul className="wb-compact-list">
                      {(dashboard?.savedWhiteboards || []).slice(0, 6).map((r) => (
                        <li key={r.id}>
                          <div>
                            <strong>{r.name}</strong>
                            <span>
                              {r.roomCode} · {r.pageCount} pages · {r.objectCount} items
                            </span>
                          </div>
                          <button
                            type="button"
                            className="wb-btn wb-btn-secondary wb-btn-xs"
                            onClick={() => handleOpenExistingRoom(r)}
                          >
                            Reopen
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="wb-section-block">
                  <div className="wb-section-head">
                    <h2>
                      <Activity size={18} /> Recent Activity
                    </h2>
                  </div>
                  {(dashboard?.activityLogs || []).length === 0 ? (
                    <div className="wb-empty-state">Activity history will appear as you collaborate.</div>
                  ) : (
                    <ul className="wb-compact-list">
                      {(dashboard?.activityLogs || []).slice(0, 8).map((log) => (
                        <li key={log.id}>
                          <div>
                            <strong>{log.actorName}</strong> — {log.detail}
                            <span>{formatRelative(log.createdAt)}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* 2. CREATE ROOM */}
          {section === 'create' && (
            <div className="wb-form-page">
              <div className="wb-form-page-head">
                <h1>Create a New Whiteboard Room</h1>
                <p>
                  Configure access permissions, optional password, and room settings. A unique
                  unpredictable room code and direct shareable link will be generated automatically.
                </p>
              </div>

              <form onSubmit={handleCreateRoom} className="wb-card-form">
                <div className="wb-form-grid-2">
                  <label className="wb-field">
                    <span>Room Name *</span>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Grade 9 Algebra Classroom"
                      value={roomName}
                      onChange={(e) => setRoomName(e.target.value)}
                    />
                  </label>
                  <label className="wb-field">
                    <span>Subject / Category</span>
                    <select value={roomSubject} onChange={(e) => setRoomSubject(e.target.value)}>
                      {SUBJECT_CATEGORIES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="wb-field">
                  <span>Room Description (optional)</span>
                  <textarea
                    rows={2}
                    placeholder="Topics, agenda, or instructions for participants…"
                    value={roomDesc}
                    onChange={(e) => setRoomDesc(e.target.value)}
                  />
                </label>

                <div className="wb-form-grid-2">
                  <label className="wb-field">
                    <span>Room Type</span>
                    <select
                      value={roomType}
                      onChange={(e) => setRoomType(e.target.value as RoomType)}
                    >
                      <option value="code">Anyone with Room Code / Link</option>
                      <option value="private">Private (Owner & Invited Users Only)</option>
                      <option value="public">Public (Open Room)</option>
                    </select>
                  </label>

                  <label className="wb-field">
                    <span>Default Access Permissions</span>
                    <select
                      value={roomPermission}
                      onChange={(e) => setRoomPermission(e.target.value as AccessPermission)}
                    >
                      <option value="draw">View and Draw</option>
                      <option value="full">Full Collaboration</option>
                      <option value="view">View Only</option>
                    </select>
                  </label>
                </div>

                <div className="wb-form-grid-2">
                  <label className="wb-field">
                    <span>Optional Room Password</span>
                    <input
                      type="password"
                      placeholder="Leave empty for no password"
                      value={roomPassword}
                      onChange={(e) => setRoomPassword(e.target.value)}
                    />
                  </label>

                  <label className="wb-field">
                    <span>Optional Expiration Date</span>
                    <input
                      type="datetime-local"
                      value={roomExpiresAt}
                      onChange={(e) => setRoomExpiresAt(e.target.value)}
                    />
                  </label>
                </div>

                <div className="wb-checkbox-group">
                  <label className="wb-checkbox-row">
                    <input
                      type="checkbox"
                      checked={editingEnabled}
                      onChange={(e) => setEditingEnabled(e.target.checked)}
                    />
                    <span>Enable participant editing on join</span>
                  </label>
                  <label className="wb-checkbox-row">
                    <input
                      type="checkbox"
                      checked={guestAccessEnabled}
                      onChange={(e) => setGuestAccessEnabled(e.target.checked)}
                    />
                    <span>Allow guest access via shareable link (with display name)</span>
                  </label>
                  <label className="wb-checkbox-row">
                    <input
                      type="checkbox"
                      checked={autoSaveHistory}
                      onChange={(e) => setAutoSaveHistory(e.target.checked)}
                    />
                    <span>Save room history automatically</span>
                  </label>
                </div>

                {createError && <p className="wb-field-error">{createError}</p>}

                <div className="wb-form-actions">
                  <button
                    type="button"
                    className="wb-btn wb-btn-secondary"
                    onClick={() => setSection('dashboard')}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="wb-btn wb-btn-primary" disabled={createBusy}>
                    <PlusCircle size={16} /> {createBusy ? 'Creating Room…' : 'Create Whiteboard'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* 3. JOIN ROOM */}
          {section === 'join' && (
            <div className="wb-form-page">
              <div className="wb-form-page-head">
                <h1>Join a Whiteboard Room</h1>
                <p>
                  Enter a room code or paste a direct invitation link to verify host information
                  before joining the live collaborative session.
                </p>
              </div>

              <form onSubmit={handleJoinRoom} className="wb-card-form">
                <label className="wb-field">
                  <span>Room Code or Invitation Link</span>
                  <div className="wb-input-with-btn">
                    <input
                      type="text"
                      required
                      placeholder="MATH-7K9P4 or https://yourdomain.com/join/MATH-7K9P4"
                      value={joinInput}
                      onChange={(e) => setJoinInput(e.target.value)}
                    />
                    <button
                      type="button"
                      className="wb-btn wb-btn-secondary"
                      disabled={joinLookupBusy}
                      onClick={() => handleLookupRoom(joinInput)}
                    >
                      <Search size={15} /> {joinLookupBusy ? 'Checking…' : 'Preview Room'}
                    </button>
                  </div>
                </label>

                {joinPreview && (
                  <div className="wb-preview-box">
                    <div className="wb-preview-head">
                      <div>
                        <h3>{joinPreview.name}</h3>
                        <p className="wb-muted-small">
                          Host: <strong>{joinPreview.ownerName}</strong> · Category:{' '}
                          {joinPreview.subjectCategory}
                        </p>
                      </div>
                      <span className="wb-live-pill">{joinPreview.liveCount} online</span>
                    </div>
                    {joinPreview.description && (
                      <p className="wb-room-card-desc">{joinPreview.description}</p>
                    )}
                    <div className="wb-room-card-badges">
                      <span className="wb-tag">Code: {joinPreview.roomCode}</span>
                      <span className="wb-tag">Type: {joinPreview.roomType}</span>
                      <span className="wb-tag">Access: {joinPreview.defaultPermission}</span>
                      {joinPreview.hasPassword && <span className="wb-tag">Password Required</span>}
                    </div>
                  </div>
                )}

                <label className="wb-field">
                  <span>Room Password (if required)</span>
                  <input
                    type="password"
                    placeholder="Enter password if the host set one"
                    value={joinPassword}
                    onChange={(e) => setJoinPassword(e.target.value)}
                  />
                </label>

                {joinError && <p className="wb-field-error">{joinError}</p>}

                <div className="wb-form-actions">
                  <button
                    type="button"
                    className="wb-btn wb-btn-secondary"
                    onClick={() => setSection('dashboard')}
                  >
                    Back
                  </button>
                  <button type="submit" className="wb-btn wb-btn-primary" disabled={joinBusy}>
                    <LogIn size={16} /> {joinBusy ? 'Connecting…' : 'Join Room'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* 4. MY WHITEBOARDS */}
          {section === 'my_boards' && (
            <div className="wb-page-stack">
              <div className="wb-section-head">
                <h1>My Whiteboards</h1>
                <button
                  type="button"
                  className="wb-btn wb-btn-primary"
                  onClick={() => setSection('create')}
                >
                  <PlusCircle size={15} /> New Room
                </button>
              </div>
              {(dashboard?.myRooms || []).length === 0 ? (
                <div className="wb-empty-state">
                  You haven’t created any whiteboards yet. Click <strong>New Room</strong> to start.
                </div>
              ) : (
                <div className="wb-room-grid">{(dashboard?.myRooms || []).map(renderRoomCard)}</div>
              )}
            </div>
          )}

          {/* 5. RECENT ROOMS */}
          {section === 'recent' && (
            <div className="wb-page-stack">
              <h1>Recent Rooms</h1>
              {(dashboard?.recentRooms || []).length === 0 ? (
                <div className="wb-empty-state">No recent rooms yet.</div>
              ) : (
                <div className="wb-room-grid">{(dashboard?.recentRooms || []).map(renderRoomCard)}</div>
              )}
            </div>
          )}

          {/* 6. SHARED WITH ME */}
          {section === 'shared' && (
            <div className="wb-page-stack">
              <h1>Shared With Me</h1>
              {(dashboard?.sharedRooms || []).length === 0 ? (
                <div className="wb-empty-state">
                  When you join someone else’s room or receive an invitation, it appears here.
                </div>
              ) : (
                <div className="wb-room-grid">{(dashboard?.sharedRooms || []).map(renderRoomCard)}</div>
              )}
            </div>
          )}

          {/* 7. PROFILE & SETTINGS */}
          {section === 'profile' && (
            <div className="wb-form-page">
              <div className="wb-form-page-head">
                <h1>Profile & Settings</h1>
                <p>Manage your display name, live cursor color, and email verification status.</p>
              </div>

              <form onSubmit={handleSaveProfile} className="wb-card-form">
                <label className="wb-field">
                  <span>Full Name</span>
                  <input
                    type="text"
                    required
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                  />
                </label>

                <label className="wb-field">
                  <span>Email Address</span>
                  <input type="email" value={user.email} disabled />
                </label>

                <label className="wb-field">
                  <span>Short Bio / Role</span>
                  <input
                    type="text"
                    placeholder="e.g. High School Mathematics Teacher"
                    value={profileBio}
                    onChange={(e) => setProfileBio(e.target.value)}
                  />
                </label>

                <div className="wb-field">
                  <span>Live Collaboration Cursor Color</span>
                  <div className="wb-swatch-row">
                    {AVATAR_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`wb-swatch wb-swatch-lg ${profileColor === c ? 'is-selected' : ''}`}
                        style={{ backgroundColor: c }}
                        onClick={() => setProfileColor(c)}
                      />
                    ))}
                  </div>
                </div>

                {profileMsg && <p className="wb-field-info">{profileMsg}</p>}

                <button type="submit" className="wb-btn wb-btn-primary" disabled={profileBusy}>
                  Save Profile Changes
                </button>
              </form>

              <div className="wb-card-form">
                <h3>
                  <ShieldCheck size={17} /> Email Verification
                </h3>
                {user.emailVerified ? (
                  <p className="wb-field-info">
                    <UserCheck size={15} /> Your email address is verified.
                  </p>
                ) : (
                  <form onSubmit={handleVerifyEmail} className="wb-form-stack">
                    <p className="wb-muted-small">
                      Enter the 6-digit verification code sent when you registered.
                      {verificationHint && ` (Current code: ${verificationHint})`}
                    </p>
                    <div className="wb-input-with-btn">
                      <input
                        type="text"
                        placeholder="6-digit code"
                        value={verifyCodeInput}
                        onChange={(e) => setVerifyCodeInput(e.target.value)}
                      />
                      <button type="submit" className="wb-btn wb-btn-primary" disabled={profileBusy}>
                        Verify Email
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}

          {/* 8. HELP & SUPPORT */}
          {section === 'help' && (
            <div className="wb-page-stack">
              <h1>Help & Support</h1>
              <div className="wb-help-grid">
                <section className="wb-card-form">
                  <h3>Quick Start Workflow</h3>
                  <ol className="wb-help-list">
                    <li>Click <strong>Create Room</strong> and configure privacy, permissions, or an optional password.</li>
                    <li>Share the generated unique code (e.g. <code>MATH-7K9P4</code>) or click <strong>Copy Link</strong>.</li>
                    <li>Collaborators join instantly on desktop, tablet, or mobile—all strokes, shapes, math objects, and pages sync live.</li>
                    <li>Everything auto-saves to persistent storage. Reopen any room anytime from your dashboard.</li>
                  </ol>
                </section>

                <section className="wb-card-form">
                  <h3>Keyboard Shortcuts</h3>
                  <div className="wb-shortcut-grid">
                    <span><code>V</code> Select / Move</span>
                    <span><code>P</code> Pen</span>
                    <span><code>N</code> Pencil</span>
                    <span><code>H</code> Highlighter</span>
                    <span><code>E</code> Eraser</span>
                    <span><code>L</code> Line</span>
                    <span><code>A</code> Arrow</span>
                    <span><code>R</code> Rectangle</span>
                    <span><code>O</code> Circle</span>
                    <span><code>T</code> Text</span>
                    <span><code>S</code> Sticky Note</span>
                    <span><code>M</code> Math Ink</span>
                    <span><code>Ctrl+Z</code> Undo</span>
                    <span><code>Ctrl+Y</code> Redo</span>
                    <span><code>+ / - / 0</code> Zoom / Fit</span>
                    <span><code>Del</code> Delete Selected</span>
                  </div>
                </section>

                <section className="wb-card-form">
                  <h3>Mathematics Teaching Toolkit</h3>
                  <p className="wb-muted-small">
                    Open the <strong>Math Tools (10)</strong> bar inside any whiteboard to toggle the
                    draggable Straight Ruler and Protractor, draw exact circles with the Compass,
                    stamp Coordinate Planes, plot functions safely (<code>x^2 - 2</code>,{' '}
                    <code>sin(x)</code>), insert Number Lines, edit LaTeX Equations with KaTeX
                    preview, insert Fractions &amp; Symbols, and place 2D/3D Geometry Shapes.
                  </p>
                </section>

                <section className="wb-card-form">
                  <h3>Room Owner Controls</h3>
                  <p className="wb-muted-small">
                    Room hosts can open the <strong>Manage</strong> panel to invite users by email,
                    switch participants between <em>Editor</em> and <em>Viewer</em>, kick disruptive
                    users immediately, lock the board, save &amp; restore version snapshots, and
                    export all pages as PNG, multi-page PDF, or JSON.
                  </p>
                </section>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Delete Room Confirmation Modal */}
      {deleteTarget && (
        <div className="wb-modal-backdrop" onClick={() => setDeleteTarget(null)}>
          <div className="wb-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Delete "{deleteTarget.name}"?</h3>
            <p className="wb-muted-small">
              This permanently removes room <strong>{deleteTarget.roomCode}</strong> and all saved
              whiteboard pages.
            </p>
            <div className="wb-modal-actions">
              <button
                type="button"
                className="wb-btn wb-btn-secondary"
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="wb-btn wb-btn-danger"
                onClick={handleDeleteRoomConfirmed}
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
