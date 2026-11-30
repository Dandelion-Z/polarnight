/**
 * Socket 连接状态机（纯函数）。
 *
 * 状态语义：
 * - `idle`：没有连接、也没有在连接（未登录或已主动断开）；
 * - `connecting`：正在握手；
 * - `connected`：握手成功；
 * - `reconnecting`：连接意外断开或 Token 到期，正在等待恢复；
 * - `replaced`：同一 Session 在别处建立了新连接（服务端踢掉本连接）。**终态**，
 *   不自动重连，避免旧连接反复抢占；
 * - `revoked`：Session 被服务端撤销。**终态**，凭证由认证层清理；
 * - `error`：本轮恢复失败（网络 / 刷新失败 / 认证失败），等待下一次显式恢复
 *   （前台切换、手动重试等），不会无限重连。
 */
export type SocketStatus =
  'idle' | 'connecting' | 'connected' | 'reconnecting' | 'replaced' | 'revoked' | 'error'

export type SocketEvent =
  | { type: 'connect-start' }
  | { type: 'connect' }
  | { type: 'disconnect'; reason?: string }
  | { type: 'token-expired' }
  | { type: 'replaced' }
  | { type: 'revoked' }
  | { type: 'error' }
  | { type: 'reset' }

/** 终态：不会被自动恢复流程拉起来 */
export function isTerminalSocketStatus(status: SocketStatus): boolean {
  return status === 'replaced' || status === 'revoked'
}

export function reduceSocketStatus(current: SocketStatus, event: SocketEvent): SocketStatus {
  if (event.type === 'reset') {
    return 'idle'
  }

  // 终态只能通过 reset 离开
  if (isTerminalSocketStatus(current)) {
    return current
  }

  switch (event.type) {
    case 'connect-start':
      return 'connecting'
    case 'connect':
      return 'connected'
    case 'disconnect':
      return current === 'connected' || current === 'connecting' ? 'reconnecting' : current
    case 'token-expired':
      return 'reconnecting'
    case 'error':
      return 'error'
    case 'replaced':
      return 'replaced'
    case 'revoked':
      return 'revoked'
    default:
      return current
  }
}
