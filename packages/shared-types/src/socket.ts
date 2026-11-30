/**
 * Socket.IO 连接状态：桌面端与未来移动端共用同一套状态机语义。
 */

export type SocketStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  /** 握手认证失败，客户端应停止自动重连、等待重新登录 */
  | 'unauthorized'
  /** 同一账号在其他位置登录，服务端主动替换了这条连接 */
  | 'replaced'
