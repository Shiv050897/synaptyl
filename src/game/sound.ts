// Accessible, gentle Web Audio API sound effects with user mute control.
// Uses pure oscillators so no external media requests can fail.

const MUTE_KEY = 'synaptyl_sound_muted_v1'

let ctx: AudioContext | null = null

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) return null
  if (!ctx) ctx = new AudioCtx()
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {})
  }
  return ctx
}

export function isSoundMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

export function setSoundMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0')
  } catch {
    // ignore storage quota errors
  }
}

function tone(
  freq: number,
  duration: number,
  type: OscillatorType = 'sine',
  gainPeak = 0.08,
  delay = 0,
) {
  if (isSoundMuted()) return
  const audio = getContext()
  if (!audio) return
  try {
    const now = audio.currentTime + delay
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, now)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    osc.connect(gain)
    gain.connect(audio.destination)
    osc.start(now)
    osc.stop(now + duration + 0.02)
  } catch {
    // ignore audio autoplay rejections gracefully
  }
}

export const soundFx = {
  select() {
    tone(520, 0.06, 'triangle', 0.04)
  },
  hint() {
    tone(660, 0.12, 'sine', 0.05, 0)
    tone(880, 0.14, 'sine', 0.04, 0.07)
  },
  correct() {
    tone(523.25, 0.12, 'triangle', 0.07, 0)
    tone(659.25, 0.14, 'triangle', 0.07, 0.08)
    tone(783.99, 0.18, 'sine', 0.06, 0.16)
  },
  incorrect() {
    tone(290, 0.12, 'sine', 0.06, 0)
    tone(245, 0.16, 'sine', 0.05, 0.09)
  },
  unlock() {
    tone(440, 0.1, 'triangle', 0.06, 0)
    tone(554.37, 0.11, 'triangle', 0.06, 0.07)
    tone(659.25, 0.14, 'triangle', 0.07, 0.14)
    tone(880, 0.22, 'sine', 0.07, 0.21)
  },
  victory() {
    const notes = [523.25, 659.25, 783.99, 1046.5]
    notes.forEach((n, i) => tone(n, 0.22, 'triangle', 0.07, i * 0.085))
  },
}
