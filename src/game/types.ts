export type WorldThemeKey = 'numerica' | 'aether' | 'lexicon' | 'chronicle' | 'circuit'
export type DifficultyTier = 'beginner' | 'intermediate' | 'advanced' | 'boss'
export type QuestionDifficulty = 'easy' | 'medium' | 'hard'
export type QuestionType = 'mcq' | 'numerical' | 'written'
export type MissionType = 'standard' | 'boss_battle' | 'revision' | 'daily_quest' | 'weekly_challenge'
export type AchievementCategory =
  | 'first_mission'
  | 'accuracy'
  | 'perfect_score'
  | 'consistency'
  | 'revision'
  | 'mastery'
  | 'improvement'
  | 'boss_battle'

export type AchievementTier = 'bronze' | 'silver' | 'gold' | 'mythic'

export interface GameQuestion {
  id: string
  prompt: string
  questionType: QuestionType
  difficulty: QuestionDifficulty
  options?: string[]
  correctOptionIndex?: number
  acceptedAnswers?: string[]
  hint?: string
  explanation: string
  xpValue: number
}

export interface Worksheet {
  id: string
  missionId: string
  levelId: string
  title: string
  instructions: string
  mode: 'practice' | 'challenge' | 'boss'
  hintsEnabled: boolean
  timeLimitSeconds?: number | null
  questions: GameQuestion[]
}

export interface LevelUnlockRules {
  passingPercentage: number
  minQuestionsAttempted: number
  requiredAccuracy: number
  requirePreviousLevel: boolean
  maxRetries: number | null
  xpReward: number
  achievementCode?: string | null
}

export interface MissionLevel {
  id: string
  missionId: string
  levelNumber: number
  title: string
  difficultyTier: DifficultyTier
  isBossLevel: boolean
  rules: LevelUnlockRules
  worksheet: Worksheet
}

export interface MissionAssignment {
  id: string
  gradeNumber: number
  groupName: string
  studentScope: 'all_class' | 'group' | 'individual'
  availableFrom: string
  dueAt: string
}

export interface Mission {
  id: string
  worldId: string
  gradeNumber: number
  subjectName: string
  chapterName: string
  topicId: string
  topicName: string
  title: string
  description: string
  missionType: MissionType
  difficultyTier: DifficultyTier
  mapX: number
  mapY: number
  sortOrder: number
  xpBonus: number
  badgeCode?: string
  levels: MissionLevel[]
  assignment?: MissionAssignment
}

export interface WorldDefinition {
  id: string
  slug: string
  themeKey: WorldThemeKey
  subjectName: string
  name: string
  tagline: string
  description: string
  artwork: string
  artworkAlt: string
  accent: string
  accentSoft: string
  accentInk: string
  unlockOrder: number
  requiredXp: number
  gradeRange: string
  chapters: string[]
}

export interface StudentLevelProgress {
  levelId: string
  status: 'locked' | 'unlocked' | 'in_progress' | 'completed'
  attemptsCount: number
  bestScorePct: number
  bestAccuracyPct: number
  lastAttemptAt?: string
  completedAt?: string
}

export interface ChallengeAttempt {
  id: string
  missionId: string
  levelId: string
  worksheetId: string
  attemptNumber: number
  passed: boolean
  questionsAttempted: number
  questionsCorrect: number
  accuracyPct: number
  scorePct: number
  timeSpentSeconds: number
  xpAwarded: number
  completedAt: string
  missedQuestionIds: string[]
}

export interface XpTransaction {
  id: string
  sourceType:
    | 'level_completion'
    | 'boss_victory'
    | 'daily_quest'
    | 'weekly_challenge'
    | 'achievement'
    | 'revision_mission'
    | 'streak_bonus'
  sourceId: string
  idempotencyKey: string
  xpDelta: number
  achievementPointsDelta: number
  label: string
  createdAt: string
}

export interface AchievementDefinition {
  id: string
  code: string
  title: string
  description: string
  category: AchievementCategory
  tier: AchievementTier
  xpReward: number
  pointsReward: number
  minAccuracy?: number
  minStreak?: number
  isRepeatable?: boolean
}

export interface StudentAchievement {
  achievementId: string
  code: string
  awardedAt: string
  context?: string
}

export interface StudentStreak {
  currentStreak: number
  longestStreak: number
  lastActiveDate: string | null
  dailyQuestionsToday: number
  weeklyXp: number
  weeklyLevelsCompleted: number
}

export interface MasteryRecord {
  topicId: string
  topicName: string
  worldId: string
  subjectName: string
  masteryScore: number
  accuracyPct: number
  totalAttempts: number
  correctAttempts: number
  repeatedMistakes: number
  avgTimeSeconds: number
  currentDifficulty: QuestionDifficulty
  improvementDelta: number
  needsRevision: boolean
  lastPractisedAt: string
  missedQuestionIds: string[]
}

export interface DailyQuest {
  id: string
  title: string
  description: string
  target: number
  progress: number
  xpReward: number
  claimed: boolean
}

export interface WeeklyChallenge {
  id: string
  title: string
  description: string
  target: number
  progress: number
  xpReward: number
  badgeTitle: string
  claimed: boolean
}

export interface LevelCompletionResult {
  attempt: ChallengeAttempt
  passed: boolean
  reasonsFailed: string[]
  xpEarned: number
  nextLevelUnlocked: boolean
  awardedAchievements: AchievementDefinition[]
  newWorldUnlocked?: WorldDefinition
}
