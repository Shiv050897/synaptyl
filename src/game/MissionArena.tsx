import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Lightbulb,
  RotateCcw,
  Shield,
  Sparkles,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react'
import { gradeQuestionAnswer } from './engine'
import { isSoundMuted, setSoundMuted, soundFx } from './sound'
import type {
  LevelCompletionResult,
  Mission,
  MissionLevel,
  WorldDefinition,
} from './types'

interface MissionArenaProps {
  world: WorldDefinition
  mission: Mission
  level: MissionLevel
  gradeNumber: number
  onBack: () => void
  onComplete: (params: {
    mission: Mission
    level: MissionLevel
    answers: Record<string, { optionIndex?: number; value?: string }>
    timeSpentSeconds: number
  }) => LevelCompletionResult
  onPlayNextLevel?: (nextLevel: MissionLevel) => void
}

export default function MissionArena({
  world,
  mission,
  level,
  gradeNumber,
  onBack,
  onComplete,
  onPlayNextLevel,
}: MissionArenaProps) {
  const ws = level.worksheet
  const questions = ws.questions

  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, { optionIndex?: number; value?: string }>>({})
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean | null>>({})
  const [showHint, setShowHint] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [muted, setMuted] = useState(() => isSoundMuted())
  const [result, setResult] = useState<LevelCompletionResult | null>(null)
  const [draftNum, setDraftNum] = useState('')

  // Reset cleanly whenever level changes
  useEffect(() => {
    setIndex(0)
    setAnswers({})
    setCheckedIds({})
    setShowHint(false)
    setElapsedSec(0)
    setResult(null)
    setDraftNum('')
  }, [level.id])

  useEffect(() => {
    if (result) return
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000)
    return () => window.clearInterval(id)
  }, [result])

  const currentQ = questions[index]
  const currentAns = currentQ ? answers[currentQ.id] : undefined
  const isChecked = currentQ ? currentQ.id in checkedIds : false
  const currentVerdict = currentQ ? checkedIds[currentQ.id] : undefined

  const answeredCount = Object.keys(checkedIds).length
  const correctSoFar = Object.values(checkedIds).filter((v) => v === true).length
  const progressPct = questions.length > 0 ? Math.round(((index + (isChecked ? 1 : 0)) / questions.length) * 100) : 0
  const bossIntegrity = Math.max(0, 100 - Math.round((correctSoFar / Math.max(1, questions.length)) * 100))

  const toggleMute = () => {
    const next = !muted
    setMuted(next)
    setSoundMuted(next)
  }

  const chooseOption = (optIdx: number) => {
    if (!currentQ || isChecked) return
    soundFx.select()
    const nextAns = { optionIndex: optIdx }
    setAnswers((prev) => ({ ...prev, [currentQ.id]: nextAns }))
    if (ws.mode === 'practice') {
      const verdict = gradeQuestionAnswer(currentQ, nextAns)
      setCheckedIds((prev) => ({ ...prev, [currentQ.id]: verdict }))
      if (verdict) soundFx.correct()
      else soundFx.incorrect()
    }
  }

  const checkCurrentAnswer = () => {
    if (!currentQ || isChecked) return
    const payload =
      currentQ.questionType === 'mcq'
        ? currentAns
        : { value: draftNum.trim() }
    if (!payload) return
    if (currentQ.questionType !== 'mcq' && !payload.value) return

    setAnswers((prev) => ({ ...prev, [currentQ.id]: payload }))
    const verdict = gradeQuestionAnswer(currentQ, payload)
    setCheckedIds((prev) => ({ ...prev, [currentQ.id]: verdict }))
    if (verdict === true || verdict === null) soundFx.correct()
    else soundFx.incorrect()
  }

  const goNextOrFinish = () => {
    if (index < questions.length - 1) {
      setIndex((i) => i + 1)
      setShowHint(false)
      setDraftNum('')
      soundFx.select()
      return
    }
    const finalRes = onComplete({
      mission,
      level,
      answers,
      timeSpentSeconds: elapsedSec,
    })
    setResult(finalRes)
    if (finalRes.passed) {
      if (finalRes.nextLevelUnlocked || finalRes.newWorldUnlocked) soundFx.unlock()
      soundFx.victory()
    } else {
      soundFx.incorrect()
    }
  }

  const retryLevel = () => {
    setIndex(0)
    setAnswers({})
    setCheckedIds({})
    setShowHint(false)
    setElapsedSec(0)
    setResult(null)
    setDraftNum('')
    soundFx.select()
  }

  const nextLevelObj = mission.levels.find((l) => l.levelNumber === level.levelNumber + 1)
  const formatTime = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`

  return (
    <div
      className="gm-arena"
      style={
        {
          '--world-accent': world.accent,
          '--world-soft': world.accentSoft,
          '--world-ink': world.accentInk,
        } as React.CSSProperties
      }
    >
      {/* World-themed expedition header with crisp scrim for WCAG AA contrast */}
      <div className="gm-arena-banner">
        <img
          src={world.artwork}
          alt={world.artworkAlt}
          referrerPolicy="no-referrer"
          className="gm-arena-banner-img"
        />
        <div className="gm-arena-scrim" />
        <div className="gm-arena-banner-inner">
          <div className="gm-arena-nav-row">
            <button type="button" className="gm-ghost-light" onClick={onBack}>
              <ArrowLeft size={16} aria-hidden="true" />
              Back to {world.name}
            </button>

            <div className="gm-arena-hud-controls">
              <span className="gm-hud-metric gm-tabular">
                <Clock size={15} aria-hidden="true" />
                {formatTime(elapsedSec)}
              </span>
              <span className="gm-hud-metric gm-tabular">
                +{level.rules.xpReward} XP reward
              </span>
              <button
                type="button"
                className="gm-icon-light"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
                title={muted ? 'Sound muted' : 'Sound on'}
              >
                {muted ? <VolumeX size={17} aria-hidden="true" /> : <Volume2 size={17} aria-hidden="true" />}
              </button>
            </div>
          </div>

          <div className="gm-arena-title-block">
            <div className="gm-breadcrumb-light">
              <span>Class {gradeNumber}</span>
              <span aria-hidden="true">·</span>
              <span>{world.subjectName}</span>
              <span aria-hidden="true">·</span>
              <span>{mission.chapterName}</span>
              <span aria-hidden="true">·</span>
              <span>{mission.topicName}</span>
            </div>
            <h1>
              {level.isBossLevel ? 'Boss Battle: ' : `Level ${level.levelNumber}: `}
              {level.title}
            </h1>
            <p className="gm-arena-sub">
              {ws.title} · Passing ≥ {level.rules.passingPercentage}% · Accuracy ≥ {level.rules.requiredAccuracy}% · Min{' '}
              {level.rules.minQuestionsAttempted} questions
            </p>
          </div>
        </div>
      </div>

      <div className="gm-arena-body">
        {level.isBossLevel && !result && (
          <div className="gm-boss-bar" aria-label="Boss shield status">
            <div className="gm-boss-head">
              <span className="gm-boss-title">
                <Shield size={16} aria-hidden="true" />
                Unit Boss Shield
              </span>
              <span className="gm-tabular">
                {bossIntegrity}% remaining · {correctSoFar}/{questions.length} hits landed
              </span>
            </div>
            <div className="gm-bar-track">
              <span className="gm-bar-fill is-boss" style={{ width: `${bossIntegrity}%` }} />
            </div>
          </div>
        )}

        {result ? (
          <section className={`gm-victory-card ${result.passed ? 'is-passed' : 'is-retry'}`} aria-live="polite">
            <div className="gm-victory-header">
              <div className="gm-victory-icon">
                {result.passed ? <Sparkles size={26} aria-hidden="true" /> : <RotateCcw size={24} aria-hidden="true" />}
              </div>
              <div>
                <p className="gm-kicker">
                  {result.passed
                    ? level.isBossLevel
                      ? 'Boss defeated · Verified victory'
                      : 'Level cleared · Verified mastery'
                    : 'Not unlocked yet · Review & retry'}
                </p>
                <h2>
                  {result.passed
                    ? `${mission.title}: Level ${level.levelNumber} Complete`
                    : 'Keep going — you are close to passing'}
                </h2>
              </div>
            </div>

            <div className="gm-result-stats">
              <div>
                <strong className="gm-tabular">{result.attempt.scorePct}%</strong>
                <span>Passing score (need {level.rules.passingPercentage}%)</span>
              </div>
              <div>
                <strong className="gm-tabular">{result.attempt.accuracyPct}%</strong>
                <span>Accuracy (need {level.rules.requiredAccuracy}%)</span>
              </div>
              <div>
                <strong className="gm-tabular">
                  {result.attempt.questionsCorrect}/{questions.length}
                </strong>
                <span>Verified correct</span>
              </div>
              <div>
                <strong className="gm-tabular">+{result.xpEarned} XP</strong>
                <span>
                  {result.xpEarned > 0
                    ? 'Added to XP ledger'
                    : result.passed
                      ? 'First-clear XP already earned'
                      : 'Pass level to claim XP'}
                </span>
              </div>
            </div>

            {!result.passed && result.reasonsFailed.length > 0 && (
              <div className="gm-rule-checklist">
                <strong>Unlock requirements still needed:</strong>
                <ul>
                  {result.reasonsFailed.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </div>
            )}

            {result.awardedAchievements.length > 0 && (
              <div className="gm-earned-strip">
                <div className="gm-earned-title">
                  <Award size={18} aria-hidden="true" />
                  <span>New badges unlocked</span>
                </div>
                <div className="gm-earned-grid">
                  {result.awardedAchievements.map((ach) => (
                    <div key={ach.id} className="gm-earned-item">
                      <strong>{ach.title}</strong>
                      <span>
                        {ach.description} · +{ach.xpReward} XP
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {result.newWorldUnlocked && (
              <div className="gm-world-unlock-banner">
                <strong>New World Unlocked: {result.newWorldUnlocked.name}</strong>
                <span>
                  {result.newWorldUnlocked.subjectName} is now open on your Adventure Atlas.
                </span>
              </div>
            )}

            <div className="gm-review-list">
              <h3>Worksheet review</h3>
              {questions.map((q, idx) => {
                const ans = answers[q.id]
                const ok = ans ? gradeQuestionAnswer(q, ans) : false
                return (
                  <div key={q.id} className={`gm-review-row ${ok ? 'is-ok' : 'is-miss'}`}>
                    <div className="gm-review-top">
                      <span className="gm-tabular">Q{idx + 1}</span>
                      <strong>{q.prompt}</strong>
                      <span className="gm-review-state">{ok ? 'Correct' : 'To revise'}</span>
                    </div>
                    <p>{q.explanation}</p>
                  </div>
                )
              })}
            </div>

            <div className="gm-victory-actions">
              <button type="button" className="gm-btn gm-btn-outline" onClick={onBack}>
                Back to mission map
              </button>
              <button type="button" className="gm-btn gm-btn-outline" onClick={retryLevel}>
                <RotateCcw size={15} aria-hidden="true" />
                Retry worksheet
              </button>
              {result.passed && nextLevelObj && onPlayNextLevel && (
                <button
                  type="button"
                  className="gm-btn gm-btn-world"
                  onClick={() => onPlayNextLevel(nextLevelObj)}
                >
                  Next: {nextLevelObj.title}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          </section>
        ) : currentQ ? (
          <section className="gm-q-card" aria-live="polite">
            <div className="gm-q-progress-wrap">
              <div className="gm-q-meta">
                <span className="gm-tabular">
                  Question {index + 1} of {questions.length}
                </span>
                <span aria-hidden="true">·</span>
                <span>Difficulty: {currentQ.difficulty}</span>
                <span aria-hidden="true">·</span>
                <span className="gm-tabular">{answeredCount} verified</span>
              </div>
              <div className="gm-bar-track">
                <span className="gm-bar-fill" style={{ width: `${progressPct}%` }} />
              </div>
            </div>

            <p className="gm-ws-instructions">{ws.instructions}</p>
            <h2 className="gm-q-prompt">{currentQ.prompt}</h2>

            {currentQ.questionType === 'mcq' && currentQ.options ? (
              <div className="gm-q-options">
                {currentQ.options.map((opt, idx) => {
                  const selected = currentAns?.optionIndex === idx
                  const isCorrectOpt = idx === currentQ.correctOptionIndex
                  const cls = !isChecked
                    ? selected
                      ? 'is-selected'
                      : ''
                    : isCorrectOpt
                      ? 'is-right'
                      : selected
                        ? 'is-wrong'
                        : 'is-dim'

                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={isChecked}
                      className={`gm-q-opt ${cls}`}
                      onClick={() => chooseOption(idx)}
                    >
                      <span className="gm-q-opt-key">{String.fromCharCode(65 + idx)}</span>
                      <span className="gm-q-opt-label">{opt}</span>
                      {isChecked && isCorrectOpt && <span className="gm-opt-status is-right">Correct</span>}
                      {isChecked && selected && !isCorrectOpt && <span className="gm-opt-status is-wrong">Selected</span>}
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="gm-num-input-wrap">
                <label htmlFor="gm-answer-input">
                  {currentQ.questionType === 'numerical' ? 'Enter your numerical answer' : 'Write your answer'}
                </label>
                {currentQ.questionType === 'written' ? (
                  <textarea
                    id="gm-answer-input"
                    rows={4}
                    disabled={isChecked}
                    value={draftNum}
                    onChange={(e) => setDraftNum(e.target.value)}
                    placeholder="Write your step-by-step response here…"
                  />
                ) : (
                  <input
                    id="gm-answer-input"
                    type="text"
                    inputMode="decimal"
                    disabled={isChecked}
                    value={draftNum}
                    onChange={(e) => setDraftNum(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !isChecked && draftNum.trim()) {
                        e.preventDefault()
                        checkCurrentAnswer()
                      }
                    }}
                    placeholder="Type the number, e.g. 24"
                  />
                )}
              </div>
            )}

            {ws.hintsEnabled && currentQ.hint && !isChecked && (
              <div className="gm-hint-zone">
                {showHint ? (
                  <div className="gm-hint-box">
                    <Lightbulb size={16} aria-hidden="true" />
                    <span>{currentQ.hint}</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="gm-text-action"
                    onClick={() => {
                      setShowHint(true)
                      soundFx.hint()
                    }}
                  >
                    <Lightbulb size={15} aria-hidden="true" />
                    Show optional hint
                  </button>
                )}
              </div>
            )}

            {isChecked && (
              <div
                className={`gm-feedback-box ${
                  currentVerdict === true || currentVerdict === null ? 'is-right' : 'is-wrong'
                }`}
              >
                <div className="gm-feedback-head">
                  {currentVerdict === true || currentVerdict === null ? (
                    <CheckCircle2 size={18} aria-hidden="true" />
                  ) : (
                    <XCircle size={18} aria-hidden="true" />
                  )}
                  <strong>
                    {currentVerdict === true
                      ? `Correct · +${currentQ.xpValue} progress credit`
                      : currentVerdict === null
                        ? 'Written response recorded for review'
                        : 'Not quite — read the solution before continuing'}
                  </strong>
                </div>
                <p>{currentQ.explanation}</p>
              </div>
            )}

            <div className="gm-q-actions">
              {!isChecked ? (
                <button
                  type="button"
                  className="gm-btn gm-btn-world"
                  disabled={
                    currentQ.questionType === 'mcq'
                      ? typeof currentAns?.optionIndex !== 'number'
                      : !draftNum.trim()
                  }
                  onClick={checkCurrentAnswer}
                >
                  Check answer
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              ) : (
                <button type="button" className="gm-btn gm-btn-world" onClick={goNextOrFinish}>
                  {index >= questions.length - 1 ? 'Verify & complete level' : 'Next question'}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  )
}
