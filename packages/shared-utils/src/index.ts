/**
 * @polarnight/shared-utils
 *
 * 桌面端、服务端与未来移动端共用的纯函数集合。
 *
 * 约束：不依赖 Electron / React / React Native / 浏览器 DOM / Node.js 内置模块，
 * 也不访问文件系统、系统通知或 Token 存储，保证同一份代码在任何运行时都能直接调用。
 */

export { formatBadgeCount } from './badge.js'
export { getFriendDisplayName } from './friend.js'
export { graphemeLength, normalizeNickname } from './text.js'
export type { TextValidation } from './text.js'
export { getGroupLetter, groupContacts } from './contacts.js'
export type { ContactGroup } from './contacts.js'
