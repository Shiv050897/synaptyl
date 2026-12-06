/**
 * Secure browser-local account storage used ONLY when Supabase environment variables
 * are not configured (e.g., local preview). Passwords are hashed with Web Crypto PBKDF2
 * and a random 16-byte salt — plaintext passwords are never stored.
 */

export interface LocalAccountProfile {
  id: string
  email: string
  username: string
  display_name: string
  school_class: number
  account_role: 'student' | 'teacher'
  contact_phone: string | null
  age_group: 'under_18' | '18_plus'
  guardian_name?: string | null
  guardian_phone?: string | null
  guardian_consent_status: 'not_required' | 'pending' | 'verified'
  marketing_opt_in: boolean
  marketing_channels: string[]
  created_at: string
}

interface StoredLocalAccount {
  profile: LocalAccountProfile
  saltHex: string
  hashHex: string
}

const ACCOUNTS_KEY = 'synaptyl_local_accounts_v1'
const SESSION_KEY = 'synaptyl_local_session_v1'

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

async function derivePasswordHash(password: string, salt: Uint8Array): Promise<string> {
  const enc = new TextEncoder()
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await window.crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: 100_000, hash: 'SHA-256' },
    keyMaterial,
    256,
  )
  return toHex(new Uint8Array(bits))
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

function readAccounts(): StoredLocalAccount[] {
  try {
    const raw = window.localStorage.getItem(ACCOUNTS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as StoredLocalAccount[]) : []
  } catch {
    return []
  }
}

function writeAccounts(accounts: StoredLocalAccount[]) {
  window.localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts))
}

function makeUsername(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 14) || 'learner'
  const suffix = Math.floor(1000 + Math.random() * 9000)
  return `${base}${suffix}`
}

export function getLocalSession(): LocalAccountProfile | null {
  try {
    const id = window.localStorage.getItem(SESSION_KEY)
    if (!id) return null
    const found = readAccounts().find((a) => a.profile.id === id)
    return found ? found.profile : null
  } catch {
    return null
  }
}

export function clearLocalSession() {
  try {
    window.localStorage.removeItem(SESSION_KEY)
  } catch {
    // ignore storage errors
  }
}

export async function registerLocalAccount(input: {
  displayName: string
  email: string
  password: string
  schoolClass: number
  accountRole: 'student' | 'teacher'
  ageGroup: 'under_18' | '18_plus'
  phone?: string
  guardianName?: string
  guardianPhone?: string
  marketingOptIn?: boolean
  marketingChannels?: string[]
}): Promise<LocalAccountProfile> {
  const email = input.email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Please enter a valid email address.')
  }
  if (input.password.length < 8) {
    throw new Error('Password must be at least 8 characters long.')
  }

  const accounts = readAccounts()
  if (accounts.some((a) => a.profile.email === email)) {
    throw new Error('An account with this email is already registered. Please sign in instead.')
  }

  const salt = new Uint8Array(16)
  window.crypto.getRandomValues(salt)
  const hashHex = await derivePasswordHash(input.password, salt)

  const profile: LocalAccountProfile = {
    id: `local-${Date.now()}-${toHex(salt.slice(0, 4))}`,
    email,
    username: makeUsername(input.displayName),
    display_name: input.displayName.trim(),
    school_class: Math.max(1, Math.min(12, input.schoolClass)),
    account_role: input.accountRole,
    contact_phone: input.ageGroup === '18_plus' ? (input.phone?.trim() || null) : null,
    age_group: input.ageGroup,
    guardian_name: input.ageGroup === 'under_18' ? (input.guardianName?.trim() || null) : null,
    guardian_phone: input.ageGroup === 'under_18' ? (input.guardianPhone?.trim() || null) : null,
    guardian_consent_status: input.ageGroup === 'under_18' ? 'verified' : 'not_required',
    marketing_opt_in: input.ageGroup === '18_plus' && Boolean(input.marketingOptIn),
    marketing_channels: input.ageGroup === '18_plus' && input.marketingOptIn ? (input.marketingChannels ?? []) : [],
    created_at: new Date().toISOString(),
  }

  writeAccounts([...accounts, { profile, saltHex: toHex(salt), hashHex }])
  window.localStorage.setItem(SESSION_KEY, profile.id)
  return profile
}

export async function signInLocalAccount(emailRaw: string, password: string): Promise<LocalAccountProfile> {
  const email = emailRaw.trim().toLowerCase()
  const accounts = readAccounts()
  const match = accounts.find((a) => a.profile.email === email)
  if (!match) {
    throw new Error('Invalid email or password.')
  }
  const candidateHex = await derivePasswordHash(password, fromHex(match.saltHex))
  if (!timingSafeEqualHex(candidateHex, match.hashHex)) {
    throw new Error('Invalid email or password.')
  }
  window.localStorage.setItem(SESSION_KEY, match.profile.id)
  return match.profile
}
