import { useMemo, useState } from 'react'
import {
  CheckCircle2,
  Compass,
  Lock,
  Play,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react'
import { soundFx } from './sound'
import type {
  LevelUnlockRules,
  Mission,
  MissionLevel,
  StudentLevelProgress,
  WorldDefinition,
} from './types'

interface WorldMapViewProps {
  worlds: WorldDefinition[]
  missions: Mission[]
  adaptiveRevisionMissions: Mission[]
  selectedGrade: number
  totalXp: number
  isWorldUnlocked: (world: WorldDefinition) => boolean
  getLevelStatus: (mission: Mission, level: MissionLevel) => StudentLevelProgress
  canRetryLevel: (mission: Mission, level: MissionLevel) => { allowed: boolean; reason?: string }
  onLaunchLevel: (world: WorldDefinition, mission: Mission, level: MissionLevel) => void
  canEditRules: boolean
  onUpdateLevelRules: (missionId: string, levelId: string, rules: LevelUnlockRules) => void
}

export default function WorldMapView({
  worlds,
  missions,
  adaptiveRevisionMissions,
  selectedGrade,
  totalXp,
  isWorldUnlocked,
  getLevelStatus,
  canRetryLevel,
  onLaunchLevel,
  canEditRules,
  onUpdateLevelRules,
}: WorldMapViewProps) {
  const [selectedWorldId, setSelectedWorldId] = useState<string>(worlds[0]?.id ?? '')
  const [selectedMissionId, setSelectedMissionId] = useState<string>('')
  const [editingLevelId, setEditingLevelId] = useState<string | null>(null)
  const [lockMessage, setLockMessage] = useState<string>('')

  const activeWorld = worlds.find((w) => w.id === selectedWorldId) ?? worlds[0]

  const worldMissions = useMemo(() => {
    const standard = missions
      .filter((m) => m.worldId === activeWorld.id)
      .sort((a, b) => a.sortOrder - b.sortOrder)
    const revisions = adaptiveRevisionMissions.filter((m) => m.worldId === activeWorld.id)
    return [...standard, ...revisions]
  }, [missions, adaptiveRevisionMissions, activeWorld.id])

  const activeMission =
    worldMissions.find((m) => m.id === selectedMissionId) ?? worldMissions[0] ?? null

  const selectWorld = (world: WorldDefinition) => {
    setLockMessage('')
    setEditingLevelId(null)
    if (!isWorldUnlocked(world)) {
      soundFx.incorrect()
      setLockMessage(
        `${world.name} (${world.subjectName}) unlocks at ${world.requiredXp} XP. Earn ${Math.max(
          0,
          world.requiredXp - totalXp,
        )} more XP by completing verified levels.`,
      )
      return
    }
    soundFx.select()
    setSelectedWorldId(world.id)
    const first = missions.find((m) => m.worldId === world.id)
    setSelectedMissionId(first?.id ?? '')
  }

  return (
    <div className="gm-atlas-wrap">
      {/* World Atlas Carousel / Grid */}
      <section className="gm-section-block" aria-label="Illustrated K–12 Learning Worlds">
        <div className="gm-block-head">
          <div>
            <p className="gm-kicker">Class {selectedGrade} · Illustrated K–12 Universe</p>
            <h2>Choose a world to explore</h2>
          </div>
          <p className="gm-block-note">
            Every subject is a distinct realm. Complete verified levels to earn XP and unlock new worlds.
          </p>
        </div>

        {lockMessage && (
          <div className="gm-inline-notice" role="status">
            <Lock size={15} aria-hidden="true" />
            <span>{lockMessage}</span>
          </div>
        )}

        <div className="gm-world-grid">
          {worlds.map((world) => {
            const unlocked = isWorldUnlocked(world)
            const isSelected = world.id === activeWorld.id
            const wMissions = missions.filter((m) => m.worldId === world.id)
            const totalLevels = wMissions.reduce((acc, m) => acc + m.levels.length, 0)
            const doneLevels = wMissions.reduce(
              (acc, m) => acc + m.levels.filter((l) => getLevelStatus(m, l).status === 'completed').length,
              0,
            )

            return (
              <button
                key={world.id}
                type="button"
                className={`gm-world-card ${isSelected ? 'is-selected' : ''} ${!unlocked ? 'is-locked' : ''}`}
                style={{ '--world-accent': world.accent } as React.CSSProperties}
                onClick={() => selectWorld(world)}
              >
                <div className="gm-world-art-wrap">
                  <img
                    src={world.artwork}
                    alt={world.artworkAlt}
                    referrerPolicy="no-referrer"
                    className="gm-world-art"
                  />
                  <div className="gm-world-scrim" />
                  <div className="gm-world-art-meta">
                    <span className="gm-world-subject">{world.subjectName}</span>
                    {!unlocked ? (
                      <span className="gm-world-lock-label">
                        <Lock size={13} aria-hidden="true" />
                        {world.requiredXp} XP
                      </span>
                    ) : (
                      <span className="gm-world-prog gm-tabular">
                        {doneLevels}/{totalLevels} levels
                      </span>
                    )}
                  </div>
                </div>
                <div className="gm-world-card-body">
                  <strong>{world.name}</strong>
                  <span>{world.tagline}</span>
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {/* Active World Visual Mission Map */}
      <section
        className="gm-map-stage"
        style={
          {
            '--world-accent': activeWorld.accent,
            '--world-soft': activeWorld.accentSoft,
            '--world-ink': activeWorld.accentInk,
          } as React.CSSProperties
        }
        aria-label={`${activeWorld.name} Mission Map`}
      >
        <div className="gm-map-canvas">
          <img
            src={activeWorld.artwork}
            alt={activeWorld.artworkAlt}
            referrerPolicy="no-referrer"
            className="gm-map-bg"
          />
          <div className="gm-map-scrim" />

          <div className="gm-map-header-overlay">
            <div>
              <span className="gm-map-kicker">
                Class {selectedGrade} · {activeWorld.subjectName} · {activeWorld.name}
              </span>
              <h3>{activeWorld.tagline}</h3>
            </div>
            <p>{activeWorld.description}</p>
          </div>

          {/* Interactive SVG Path connecting Mission Locations */}
          <svg className="gm-map-paths" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {worldMissions.map((m, i) => {
              const next = worldMissions[i + 1]
              if (!next) return null
              return (
                <line
                  key={`${m.id}-${next.id}`}
                  x1={m.mapX}
                  y1={m.mapY}
                  x2={next.mapX}
                  y2={next.mapY}
                  stroke="rgba(255,255,255,0.78)"
                  strokeWidth="0.7"
                  strokeDasharray="2 1.8"
                />
              )
            })}
          </svg>

          {/* Clickable Mission Map Nodes */}
          {worldMissions.map((m, idx) => {
            const isSel = activeMission?.id === m.id
            const completedCount = m.levels.filter((l) => getLevelStatus(m, l).status === 'completed').length
            const allDone = m.levels.length > 0 && completedCount === m.levels.length
            const hasBoss = m.levels.some((l) => l.isBossLevel)
            return (
              <button
                key={m.id}
                type="button"
                className={`gm-map-node ${isSel ? 'is-active' : ''} ${allDone ? 'is-done' : ''} ${
                  m.missionType === 'revision' ? 'is-revision' : ''
                }`}
                style={{ left: `${m.mapX}%`, top: `${m.mapY}%` }}
                onClick={() => {
                  soundFx.select()
                  setSelectedMissionId(m.id)
                  setEditingLevelId(null)
                }}
              >
                <span className="gm-node-pin">
                  {allDone ? (
                    <CheckCircle2 size={16} aria-hidden="true" />
                  ) : m.missionType === 'revision' ? (
                    <RefreshCw size={15} aria-hidden="true" />
                  ) : hasBoss ? (
                    <Shield size={15} aria-hidden="true" />
                  ) : (
                    <Compass size={15} aria-hidden="true" />
                  )}
                </span>
                <span className="gm-node-label">
                  <strong>
                    {m.missionType === 'revision' ? 'Revision' : `Mission ${idx + 1}`}: {m.title}
                  </strong>
                  <small className="gm-tabular">
                    {completedCount}/{m.levels.length} levels
                  </small>
                </span>
              </button>
            )
          })}
        </div>

        {/* Selected Mission & Level Progression Deck */}
        {activeMission && (
          <div className="gm-mission-deck">
            <div className="gm-mission-deck-head">
              <div>
                <div className="gm-hierarchy-line">
                  <span>Class {selectedGrade}</span>
                  <span aria-hidden="true">→</span>
                  <span>{activeMission.subjectName}</span>
                  <span aria-hidden="true">→</span>
                  <span>{activeWorld.name}</span>
                  <span aria-hidden="true">→</span>
                  <span>{activeMission.chapterName}</span>
                  <span aria-hidden="true">→</span>
                  <span>{activeMission.topicName}</span>
                </div>
                <h3>{activeMission.title}</h3>
                <p>{activeMission.description}</p>
              </div>
              <div className="gm-mission-meta-right">
                <span className="gm-tabular">Bonus +{activeMission.xpBonus} XP</span>
                {activeMission.assignment && (
                  <span>
                    Assigned to {activeMission.assignment.groupName} · Due {activeMission.assignment.dueAt}
                  </span>
                )}
              </div>
            </div>

            <div className="gm-levels-list">
              {activeMission.levels.map((level) => {
                const prog = getLevelStatus(activeMission, level)
                const retryState = canRetryLevel(activeMission, level)
                const isEditing = editingLevelId === level.id

                return (
                  <article
                    key={level.id}
                    className={`gm-level-card ${prog.status === 'completed' ? 'is-completed' : ''} ${
                      prog.status === 'locked' ? 'is-locked' : ''
                    } ${level.isBossLevel ? 'is-boss' : ''}`}
                  >
                    <div className="gm-level-main">
                      <div className="gm-level-head">
                        <span className="gm-level-num gm-tabular">
                          {level.isBossLevel ? 'BOSS' : `L${level.levelNumber}`}
                        </span>
                        <div>
                          <h4>{level.title}</h4>
                          <div className="gm-level-meta">
                            <span>Worksheet: {level.worksheet.title}</span>
                            <span aria-hidden="true">·</span>
                            <span className="gm-tabular">{level.worksheet.questions.length} questions</span>
                            <span aria-hidden="true">·</span>
                            <span>{level.difficultyTier}</span>
                            <span aria-hidden="true">·</span>
                            <span className="gm-tabular">+{level.rules.xpReward} XP</span>
                          </div>
                        </div>
                      </div>

                      <div className="gm-level-rules-line">
                        <span>Pass ≥ {level.rules.passingPercentage}%</span>
                        <span aria-hidden="true">·</span>
                        <span>Accuracy ≥ {level.rules.requiredAccuracy}%</span>
                        <span aria-hidden="true">·</span>
                        <span>Min {level.rules.minQuestionsAttempted} attempted</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {level.rules.maxRetries === null
                            ? 'Unlimited retries'
                            : `${prog.attemptsCount}/${level.rules.maxRetries} retries used`}
                        </span>
                        {prog.attemptsCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <strong className="gm-tabular">Best {prog.bestScorePct}%</strong>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="gm-level-actions">
                      {canEditRules && (
                        <button
                          type="button"
                          className="gm-btn gm-btn-outline gm-btn-sm"
                          onClick={() => setEditingLevelId(isEditing ? null : level.id)}
                        >
                          <SlidersHorizontal size={14} aria-hidden="true" />
                          Rules
                        </button>
                      )}

                      {prog.status === 'locked' ? (
                        <button type="button" className="gm-btn gm-btn-locked" disabled title={retryState.reason}>
                          <Lock size={15} aria-hidden="true" />
                          Locked
                        </button>
                      ) : !retryState.allowed ? (
                        <button type="button" className="gm-btn gm-btn-locked" disabled title={retryState.reason}>
                          Retry cap reached
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={`gm-btn ${level.isBossLevel ? 'gm-btn-boss' : 'gm-btn-world'}`}
                          onClick={() => {
                            soundFx.select()
                            onLaunchLevel(activeWorld, activeMission, level)
                          }}
                        >
                          {level.isBossLevel ? (
                            <>
                              <Shield size={15} aria-hidden="true" />
                              {prog.status === 'completed' ? 'Rematch Boss' : 'Challenge Boss'}
                            </>
                          ) : prog.status === 'completed' ? (
                            <>
                              <Sparkles size={15} aria-hidden="true" />
                              Practise again
                            </>
                          ) : (
                            <>
                              <Play size={15} aria-hidden="true" />
                              Start level
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {/* Inline Teacher Unlock Rules Editor */}
                    {isEditing && (
                      <div className="gm-rule-editor">
                        <div className="gm-rule-editor-head">
                          <strong>Teacher Level Unlock & Passing Rules</strong>
                          <span>Changes apply immediately to unlock evaluation.</span>
                        </div>
                        <div className="gm-rule-grid">
                          <label>
                            Passing score (%)
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={level.rules.passingPercentage}
                              onChange={(e) =>
                                onUpdateLevelRules(activeMission.id, level.id, {
                                  ...level.rules,
                                  passingPercentage: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                                })
                              }
                            />
                          </label>
                          <label>
                            Required accuracy (%)
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={level.rules.requiredAccuracy}
                              onChange={(e) =>
                                onUpdateLevelRules(activeMission.id, level.id, {
                                  ...level.rules,
                                  requiredAccuracy: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                                })
                              }
                            />
                          </label>
                          <label>
                            Min questions attempted
                            <input
                              type="number"
                              min={1}
                              max={Math.max(1, level.worksheet.questions.length)}
                              value={level.rules.minQuestionsAttempted}
                              onChange={(e) =>
                                onUpdateLevelRules(activeMission.id, level.id, {
                                  ...level.rules,
                                  minQuestionsAttempted: Math.max(1, Number(e.target.value) || 1),
                                })
                              }
                            />
                          </label>
                          <label>
                            Max retries (blank = unlimited)
                            <input
                              type="number"
                              min={1}
                              placeholder="Unlimited"
                              value={level.rules.maxRetries ?? ''}
                              onChange={(e) =>
                                onUpdateLevelRules(activeMission.id, level.id, {
                                  ...level.rules,
                                  maxRetries: e.target.value ? Math.max(1, Number(e.target.value)) : null,
                                })
                              }
                            />
                          </label>
                          <label>
                            XP reward
                            <input
                              type="number"
                              min={0}
                              step={5}
                              value={level.rules.xpReward}
                              onChange={(e) =>
                                onUpdateLevelRules(activeMission.id, level.id, {
                                  ...level.rules,
                                  xpReward: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                            />
                          </label>
                          <label className="gm-rule-checkbox">
                            <input
                              type="checkbox"
                              checked={level.rules.requirePreviousLevel}
                              onChange={(e) =>
                                onUpdateLevelRules(activeMission.id, level.id, {
                                  ...level.rules,
                                  requirePreviousLevel: e.target.checked,
                                })
                              }
                            />
                            <span>Require previous level completion</span>
                          </label>
                        </div>
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
