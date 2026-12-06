import GameUniverse, { type UniverseTab } from './game/GameUniverse'

type Props = {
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
  onStudy: (classNumber?: number) => void
}

export default function Home({
  userKey,
  displayName,
  signedIn,
  isAdmin,
  initialGrade,
  initialTab,
  onSignIn,
  onJoin,
  onAccount,
  onAdmin,
  onStudy,
}: Props) {
  return (
    <GameUniverse
      userKey={userKey}
      displayName={displayName}
      signedIn={signedIn}
      isAdmin={isAdmin}
      initialGrade={initialGrade}
      initialTab={initialTab}
      onSignIn={onSignIn}
      onJoin={onJoin}
      onAccount={onAccount}
      onAdmin={onAdmin}
      onClassicStudy={onStudy}
    />
  )
}
