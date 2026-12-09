export type RoomType = 'private' | 'code' | 'public'
export type AccessPermission = 'view' | 'draw' | 'full'
export type MemberRole = 'owner' | 'editor' | 'viewer'
export type PageBackgroundStyle = 'plain' | 'grid' | 'dots' | 'ruled' | 'coordinate'

export type WhiteboardTool =
  | 'select'
  | 'pen'
  | 'pencil'
  | 'highlighter'
  | 'eraser'
  | 'line'
  | 'arrow'
  | 'rectangle'
  | 'circle'
  | 'triangle'
  | 'text'
  | 'sticky'
  | 'compass'
  | 'math_ink'

export type GeometryVariant =
  | 'right_triangle'
  | 'equilateral_triangle'
  | 'parallelogram'
  | 'pentagon'
  | 'hexagon'
  | 'cube'
  | 'cylinder'
  | 'cone'
  | 'angle_arc'

export interface WbUser {
  id: string
  fullName: string
  email: string
  avatarColor: string
  bio: string
  emailVerified: boolean
  createdAt: string
}

export interface WhiteboardObject {
  id: string
  pageId: string
  type:
    | 'pen'
    | 'pencil'
    | 'highlighter'
    | 'line'
    | 'arrow'
    | 'rectangle'
    | 'circle'
    | 'triangle'
    | 'text'
    | 'sticky'
    | 'image'
    | 'equation'
    | 'graph'
    | 'coordinate_plane'
    | 'number_line'
    | 'geometry'
  x: number
  y: number
  width?: number
  height?: number
  x2?: number
  y2?: number
  points?: Array<{ x: number; y: number }>
  strokeColor: string
  fillColor: string
  strokeWidth: number
  opacity: number
  text?: string
  fontSize?: number
  fontFamily?: string
  stickyColor?: string
  imageDataUrl?: string
  latex?: string
  graphExpression?: string
  graphMinX?: number
  graphMaxX?: number
  numberLineMin?: number
  numberLineMax?: number
  numberLineStep?: number
  geometryVariant?: GeometryVariant
  createdBy?: string
  updatedBy?: string
  updatedAt?: string
  seq?: number
}

export interface WhiteboardPage {
  id: string
  roomId: string
  title: string
  order: number
  backgroundColor: string
  backgroundStyle: PageBackgroundStyle
  objects: WhiteboardObject[]
  createdAt: string
  updatedAt: string
}

export interface RoomMember {
  id: string
  roomId: string
  userId: string | null
  displayName: string
  email?: string
  cursorColor: string
  role: MemberRole
  isGuest: boolean
  joinedAt: string
  lastSeenAt: string
}

export interface LiveParticipant {
  clientId: string
  memberId: string | null
  userId: string | null
  displayName: string
  cursorColor: string
  role: MemberRole
}

export interface RemoteCursor {
  clientId: string
  displayName: string
  cursorColor: string
  pageId: string
  x: number
  y: number
  updatedAt: number
}

export interface RoomVersionMeta {
  id: string
  versionNumber: number
  label: string
  createdByName: string
  createdAt: string
}

export interface UploadedFileMeta {
  id: string
  roomId: string
  pageId: string | null
  uploadedBy: string
  fileName: string
  mimeType: string
  byteSize: number
  createdAt: string
}

export interface RoomSummary {
  id: string
  ownerId: string
  ownerName: string
  roomCode: string
  name: string
  description: string
  subjectCategory: string
  roomType: RoomType
  defaultPermission: AccessPermission
  editingEnabled: boolean
  guestAccessEnabled: boolean
  isLocked: boolean
  isClosed: boolean
  isExpired: boolean
  hasPassword: boolean
  expiresAt: string | null
  pageCount: number
  objectCount: number
  memberCount: number
  liveCount: number
  lastActivityAt: string
  lastSavedAt: string
  createdAt: string
}

export interface RoomPreview {
  id: string
  roomCode: string
  name: string
  description: string
  subjectCategory: string
  ownerName: string
  roomType: RoomType
  defaultPermission: AccessPermission
  guestAccessEnabled: boolean
  hasPassword: boolean
  isLocked: boolean
  isClosed: boolean
  isExpired: boolean
  liveCount: number
}

export interface NotificationItem {
  id: string
  userId: string
  roomId: string | null
  kind: 'invite' | 'join' | 'permission' | 'room_update' | 'version' | 'info'
  title: string
  body: string
  isRead: boolean
  createdAt: string
}

export interface ActivityLogItem {
  id: string
  roomId: string | null
  userId: string | null
  actorName: string
  action: string
  detail: string
  createdAt: string
}

export interface DashboardPayload {
  myRooms: RoomSummary[]
  sharedRooms: RoomSummary[]
  recentRooms: RoomSummary[]
  savedWhiteboards: RoomSummary[]
  activityLogs: ActivityLogItem[]
  notifications: NotificationItem[]
}

export interface ActiveRoomState extends RoomSummary {
  seq: number
  pages: WhiteboardPage[]
  members: RoomMember[]
  versions: RoomVersionMeta[]
  uploadedFiles: UploadedFileMeta[]
}
