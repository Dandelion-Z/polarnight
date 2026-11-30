/**
 * @polarnight/shared-types
 *
 * 桌面端（Electron + React）、服务端（Express + Socket.IO）与未来移动端
 * （React Native / Expo）共用的类型定义。本包只有类型，不包含任何运行时代码，
 * 也不依赖 Electron、React、React Native 或 Node.js 内置模块。
 */

export type * from './auth.js'
export type * from './user.js'
export type * from './friend.js'
export type * from './conversation.js'
export type * from './message.js'
export type * from './presence.js'
export type * from './socket.js'
export type * from './api.js'
