/**
 * 在线状态（Socket.IO presence）相关的共享类型。
 *
 * 服务端只按当前用户的好友范围计算在线用户，见
 * `apps/server/src/socket/index.ts` 的 `presence:get` 处理。
 */

/** presence:snapshot 事件负载：当前用户在线好友的 ID 列表 */
export type PresenceSnapshot = {
  onlineFriendIds: string[]
}
