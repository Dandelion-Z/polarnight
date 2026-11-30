import type { ConversationReadState } from '@polarnight/shared-types'

/**
 * 已读上报合并器。
 *
 * 连续收到多条消息时只上报「最新的那条」：请求串行 + 延迟合并，
 * 既不会因为逐条上报打出一串请求，也不会让已读位置回退。
 */
export type ReadReporterDeps = {
  /** 上报一次已读，返回服务端权威状态 */
  markRead: (peerId: string, messageId: string) => Promise<ConversationReadState>
  /** 上报成功后更新会话缓存 */
  onState: (peerId: string, state: ConversationReadState) => void
  /** 合并窗口，默认 400ms */
  delayMs?: number
  /** 上报失败回调（默认忽略，位置留待下次上报重试） */
  onError?: (error: unknown) => void
}

export type ReadReporter = {
  /** 记录最新已读位置；实际请求会被合并并延后发送 */
  report: (peerId: string, messageId: string) => void
  /** 立即发送待处理的上报（离开聊天页时调用） */
  flush: () => Promise<void>
  /** 丢弃定时器（卸载时调用） */
  dispose: () => void
}

type PendingJob = { peerId: string; messageId: string }

const DEFAULT_DELAY_MS = 400

export function createReadReporter(deps: ReadReporterDeps): ReadReporter {
  const delayMs = deps.delayMs ?? DEFAULT_DELAY_MS

  let timer: ReturnType<typeof setTimeout> | null = null
  let pending: PendingJob | null = null
  let inFlight: Promise<void> | null = null
  let lastSent = new Map<string, string>()

  function schedule(): void {
    if (timer !== null || inFlight !== null) {
      return
    }

    timer = setTimeout(() => {
      timer = null
      void drain()
    }, delayMs)
  }

  async function drain(): Promise<void> {
    if (inFlight !== null) {
      return
    }

    const job = pending
    if (!job) {
      return
    }

    // 同一位置不重复请求（例如重新进入会话后又上报同一条）
    if (lastSent.get(job.peerId) === job.messageId && pending === job) {
      pending = null
      return
    }

    pending = null

    inFlight = (async () => {
      try {
        const state = await deps.markRead(job.peerId, job.messageId)
        lastSent.set(job.peerId, job.messageId)
        deps.onState(job.peerId, state)
      } catch (error) {
        // 失败不记录位置，下一次 report 会重试
        deps.onError?.(error)
      }
    })()

    try {
      await inFlight
    } finally {
      inFlight = null
      if (pending) {
        schedule()
      }
    }
  }

  return {
    report(peerId, messageId) {
      if (messageId === '') {
        return
      }
      pending = { peerId, messageId }
      schedule()
    },

    async flush() {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      await drain()
    },

    dispose() {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      pending = null
      lastSent = new Map()
    }
  }
}
