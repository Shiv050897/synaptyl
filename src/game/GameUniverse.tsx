import { useEffect, useState } from 'react'
import {
  Award,
  BarChart3,
  BookOpenCheck,
  Compass,
  Flame,
  Hammer,
  Layers,
  Sparkles,
  Target,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { AnalyticsView } from '../qbank/AnalyticsView'
import { DailyPracticeView } from '../qbank/DailyPracticeView'
import { QuestionStudio } from '../qbank/QuestionStudio'
import { useQuestionBank } from '../qbank/store'
import { SITE } from '../siteConfig'
import AchievementsView from './AchievementsView'
import { useGameUniverse } from './engine'
import MissionArena from './MissionArena'
import MissionCreator from './MissionCreator'
import QuestsMasteryView from './QuestsMasteryView'
import { isSoundMuted, setSoundMuted, soundFx } from './sound'
import type { Mission, MissionLevel, WorldDefinition } from './types'
import WorldMapView from './WorldMapView'
import './game.css'

export type UniverseTab = 'daily' | 'atlas' | 'quests' | 'analytics' | 'vault' | 'studio' | 'creator'

export interface GameUniverseProps {
  userKey: string
  displayName?: string | null
  signedIn: boolean
  isAdmin: boolean
  initialGrade?: number
  initialTab?: UniverseTab
  onSignIn: () => void
  onJoin: () => void
  onAccount: () => void
  onAdmin: () => void
  onClassicStudy?: (classNumber?: number) => void
}

export default function GameUniverse({
  userKey,
  displayName,
  signedIn,
  isAdmin,
  initialGrade,
  initialTab = 'atlas',
  onSignIn,
  onJoin,
  onAccount,
  onAdmin,
  onClassicStudy,
}: GameUniverseProps) {
  const universe = useGameUniverse(userKey)
  const qbank = useQuestionBank(userKey, displayName || 'Learner')
  const [activeTab, setActiveTab] = useState<UniverseTab>(initialTab)
  const [muted, setMuted] = useState(() => isSoundMuted())
  const [focusQuestionId, setFocusQuestionId] = useState<string | null>(null)
  const [activePlay, setActivePlay] = useState<{
    world: WorldDefinition
    missionId: string
    levelId: string
  } | null>(null)

  useEffect(() => {
    if (typeof initialGrade === 'number' && initialGrade >= 1 && initialGrade <= 12) {
      universe.setSelectedGrade(initialGrade)
    }
  }, [initialGrade, universe.setSelectedGrade])

  useEffect(() => {
    setActiveTab(initialTab)
  }, [initialTab])

  const toggleMute = () => {
    const next = !muted
    setMuted(next)
    setSoundMuted(next)
  }

  const allAvailableMissions = [...universe.missions, ...universe.adaptiveRevisionMissions]
  const activeMission = activePlay
    ? allAvailableMissions.find((m) => m.id === activePlay.missionId) ?? null
    : null
  const activeLevel =
    activePlay && activeMission
      ? activeMission.levels.find((l) => l.id === activePlay.levelId) ?? null
      : null

  const launchLevel = (world: WorldDefinition, mission: Mission, level: MissionLevel) => {
    setActivePlay({ world, missionId: mission.id, levelId: level.id })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const switchTab = (next: UniverseTab) => {
    soundFx.select()
    setActivePlay(null)
    setActiveTab(next)
  }

  const xpPct = Math.min(100, Math.round((universe.xpIntoLevel / universe.xpForNextLevel) * 100))
  const unclaimedQuests =
    universe.dailyQuests.filter((q) => q.progress >= q.target && !q.claimed).length +
    universe.weeklyChallenges.filter((w) => w.progress >= w.target && !w.claimed).length

  return (
    <div className="gm-shell">
      {/* Strict 3-zone header contract: Brand — 5 single-line links — 1 primary CTA */}
      <header className="gm-header">
        <div className="gm-header-inner">
          <a
            className="brand gm-brand"
            href="#top"
            aria-label="SYNAPTYL home"
            onClick={(e) => {
              e.preventDefault()
              setActivePlay(null)
              setActiveTab('atlas')
            }}
          >
            <span className="gm-mark" aria-hidden="true">
              S
            </span>
            <span>SYNAPTYL</span>
          </a>

          <nav className="gm-nav" aria-label="Main navigation">
            <button
              type="button"
              className={`gm-nav-link ${!activePlay && activeTab === 'daily' ? 'is-current' : ''}`}
              onClick={() => switchTab('daily')}
            >
              Daily Practice
            </button>
            <button
              type="button"
              className={`gm-nav-link ${!activePlay && activeTab === 'atlas' ? 'is-current' : ''}`}
              onClick={() => switchTab('atlas')}
            >
              World Map
            </button>
            <button
              type="button"
              className={`gm-nav-link ${!activePlay && activeTab === 'analytics' ? 'is-current' : ''}`}
              onClick={() => switchTab('analytics')}
            >
              Analytics
            </button>
            <button
              type="button"
              className={`gm-nav-link ${!activePlay && activeTab === 'studio' ? 'is-current' : ''}`}
              onClick={() => switchTab('studio')}
            >
              Question Studio
            </button>
            {signedIn ? (
              isAdmin ? (
                <button type="button" className="gm-nav-link" onClick={onAdmin}>
                  Admin
                </button>
              ) : null
            ) : (
              <button type="button" className="gm-nav-link" onClick={onSignIn}>
                Sign in
              </button>
            )}
          </nav>

          <div className="gm-header-cta">
            <button
              type="button"
              className="gm-btn gm-btn-primary"
              onClick={signedIn ? onAccount : onJoin}
            >
              {signedIn ? 'My Account' : 'Register'}
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="gm-main">
        {activePlay && activeMission && activeLevel ? (
          <MissionArena
            world={activePlay.world}
            mission={activeMission}
            level={activeLevel}
            gradeNumber={universe.selectedGrade}
            onBack={() => setActivePlay(null)}
            onComplete={universe.submitLevelCompletion}
            onPlayNextLevel={(nextLvl) =>
              setActivePlay({
                world: activePlay.world,
                missionId: activeMission.id,
                levelId: nextLvl.id,
              })
            }
          />
        ) : (
          <div className="gm-container">
            {/* Compact Explorer Command HUD below header */}
            <section className="gm-hud" aria-label="Explorer status and controls">
              <div className="gm-hud-left">
                <div className="gm-explorer-rank">
                  <span className="gm-rank-num gm-tabular">LV {universe.explorerLevel}</span>
                  <div>
                    <div className="gm-rank-top">
                      <strong>{displayName ? `${displayName} · Explorer` : 'K–12 Adventure Explorer'}</strong>
                      <span className="gm-tabular">
                        {universe.totalXp} XP ({universe.xpIntoLevel}/{universe.xpForNextLevel} to Lv{' '}
                        {universe.explorerLevel + 1})
                      </span>
                    </div>
                    <div className="gm-bar-track gm-bar-hud">
                      <span className="gm-bar-fill" style={{ width: `${xpPct}%` }} />
                    </div>
                  </div>
                </div>
              </div>

              <div className="gm-hud-stats">
                <label className="gm-grade-select">
                  <span>Grade</span>
                  <select
                    value={universe.selectedGrade}
                    onChange={(e) => {
                      soundFx.select()
                      universe.setSelectedGrade(Number(e.target.value))
                    }}
                    aria-label="Select K–12 class"
                  >
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        Class {n}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="gm-hud-stat gm-tabular" title="Current verified daily streak">
                  <Flame size={16} aria-hidden="true" />
                  <span>{universe.streak.currentStreak}d streak</span>
                </div>

                <div className="gm-hud-stat gm-tabular" title="Verified achievement points">
                  <Award size={16} aria-hidden="true" />
                  <span>{universe.achievementPoints} pts</span>
                </div>

                <button
                  type="button"
                  className="gm-icon-btn"
                  onClick={toggleMute}
                  aria-label={muted ? 'Unmute game sound effects' : 'Mute game sound effects'}
                  title={muted ? 'Sound muted' : 'Sound effects on'}
                >
                  {muted ? <VolumeX size={17} aria-hidden="true" /> : <Volume2 size={17} aria-hidden="true" />}
                </button>
              </div>
            </section>

            {/* Workspace Mode Switcher below HUD */}
            <div className="gm-workspace-bar" role="tablist" aria-label="Learning universe sections">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'daily'}
                className={`gm-ws-tab ${activeTab === 'daily' ? 'is-active' : ''}`}
                onClick={() => switchTab('daily')}
              >
                <BookOpenCheck size={16} aria-hidden="true" />
                Daily Practice
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'atlas'}
                className={`gm-ws-tab ${activeTab === 'atlas' ? 'is-active' : ''}`}
                onClick={() => switchTab('atlas')}
              >
                <Compass size={16} aria-hidden="true" />
                Adventure Atlas
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'quests'}
                className={`gm-ws-tab ${activeTab === 'quests' ? 'is-active' : ''}`}
                onClick={() => switchTab('quests')}
              >
                <Target size={16} aria-hidden="true" />
                Quests
                {unclaimedQuests > 0 && <strong className="gm-ws-count gm-tabular">({unclaimedQuests})</strong>}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'analytics'}
                className={`gm-ws-tab ${activeTab === 'analytics' ? 'is-active' : ''}`}
                onClick={() => switchTab('analytics')}
              >
                <BarChart3 size={16} aria-hidden="true" />
                Analytics
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'vault'}
                className={`gm-ws-tab ${activeTab === 'vault' ? 'is-active' : ''}`}
                onClick={() => switchTab('vault')}
              >
                <Sparkles size={16} aria-hidden="true" />
                Trophies
                <strong className="gm-ws-count gm-tabular">
                  ({universe.earnedAchievements.length}/{universe.achievementDefinitions.length})
                </strong>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'studio'}
                className={`gm-ws-tab ${activeTab === 'studio' ? 'is-active' : ''}`}
                onClick={() => switchTab('studio')}
              >
                <Layers size={16} aria-hidden="true" />
                Question Studio
                {qbank.pendingReviews.length > 0 && (
                  <strong className="gm-ws-count gm-tabular">({qbank.pendingReviews.length})</strong>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'creator'}
                className={`gm-ws-tab ${activeTab === 'creator' ? 'is-active' : ''}`}
                onClick={() => switchTab('creator')}
              >
                <Hammer size={16} aria-hidden="true" />
                Mission Builder
              </button>

              {onClassicStudy && (
                <button
                  type="button"
                  className="gm-ws-link"
                  onClick={() => onClassicStudy(universe.selectedGrade)}
                >
                  Cloud Bank →
                </button>
              )}
            </div>

            {activeTab === 'daily' && (
              <DailyPracticeView
                qbank={qbank}
                selectedGrade={universe.selectedGrade}
                onSelectGrade={universe.setSelectedGrade}
                totalXp={universe.totalXp}
                currentStreak={universe.streak.currentStreak}
                unlockedBadgesCount={universe.earnedAchievements.length}
                soundMuted={muted}
                onAwardPracticeXp={universe.awardPracticeXp}
                onOpenWorldMap={() => switchTab('atlas')}
                initialFocusQuestionId={focusQuestionId}
                onClearFocusQuestion={() => setFocusQuestionId(null)}
              />
            )}

            {activeTab === 'atlas' && (
              <WorldMapView
                worlds={universe.worlds}
                missions={universe.missions}
                adaptiveRevisionMissions={universe.adaptiveRevisionMissions}
                selectedGrade={universe.selectedGrade}
                totalXp={universe.totalXp}
                isWorldUnlocked={universe.isWorldUnlocked}
                getLevelStatus={universe.getLevelStatus}
                canRetryLevel={universe.canRetryLevel}
                onLaunchLevel={launchLevel}
                canEditRules={true}
                onUpdateLevelRules={universe.updateLevelRules}
              />
            )}

            {activeTab === 'quests' && (
              <QuestsMasteryView
                worlds={universe.worlds}
                missions={universe.missions}
                adaptiveRevisionMissions={universe.adaptiveRevisionMissions}
                dailyQuests={universe.dailyQuests}
                weeklyChallenges={universe.weeklyChallenges}
                streak={universe.streak}
                masteryRecords={universe.masteryRecords}
                totalXp={universe.totalXp}
                isWorldUnlocked={universe.isWorldUnlocked}
                getLevelStatus={universe.getLevelStatus}
                onClaimQuest={universe.claimQuestReward}
                onLaunchLevel={launchLevel}
              />
            )}

            {activeTab === 'analytics' && (
              <AnalyticsView
                qbank={qbank}
                onPracticeQuestion={(qid) => {
                  setFocusQuestionId(qid)
                  switchTab('daily')
                }}
              />
            )}

            {activeTab === 'vault' && (
              <AchievementsView
                definitions={universe.achievementDefinitions}
                earned={universe.earnedAchievements}
                transactions={universe.xpTransactions}
                totalXp={universe.totalXp}
                achievementPoints={universe.achievementPoints}
              />
            )}

            {activeTab === 'studio' && (
              <QuestionStudio
                qbank={qbank}
                actorName={displayName || 'Teacher'}
                defaultGrade={universe.selectedGrade}
              />
            )}

            {activeTab === 'creator' && (
              <MissionCreator
                worlds={universe.worlds}
                achievements={universe.achievementDefinitions}
                existingMissions={universe.missions}
                canSyncBackend={signedIn && isAdmin}
                qbank={qbank}
                onSaveMission={universe.saveMission}
                onOpenAtlas={() => switchTab('atlas')}
              />
            )}
          </div>
        )}
      </main>

      <footer className="gm-footer" role="contentinfo">
        <div className="gm-container gm-footer-inner">
          <a
            className="brand gm-brand"
            href="#top"
            aria-label="SYNAPTYL home"
            onClick={(e) => {
              e.preventDefault()
              setActivePlay(null)
              setActiveTab('atlas')
            }}
          >
            <span className="gm-mark" aria-hidden="true">
              S
            </span>
            <span>SYNAPTYL</span>
          </a>
          <nav aria-label="Footer navigation">
            <a href="/privacy">Privacy policy</a>
            <a href="/terms">Terms of use</a>
            <a href="/contact">Contact</a>
          </nav>
          <small>
            © {new Date().getFullYear()} {SITE.name} · Grade 1–12 Question Bank &amp; Gamified Learning Universe
          </small>
        </div>
      </footer>
    </div>
  )
}
