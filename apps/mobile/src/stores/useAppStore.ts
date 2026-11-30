import { create } from 'zustand'

/**
 * 应用级 UI 状态（与服务器数据无关）。
 *
 * 只保存真正需要跨页面共享的本地状态；服务器数据一律交给 TanStack Query，
 * 不要把会话、好友列表这类数据塞进 Zustand。
 */
type AppState = {
  /** 是否已经看过欢迎页；后续可持久化到 SecureStore */
  hasSeenWelcome: boolean
  /** 当前主题模式；目前固定暗色，为将来跟随系统预留 */
  themeMode: 'dark' | 'light'
  markWelcomeSeen: () => void
  resetWelcome: () => void
  setThemeMode: (mode: 'dark' | 'light') => void
}

export const useAppStore = create<AppState>((set) => ({
  hasSeenWelcome: false,
  themeMode: 'dark',
  markWelcomeSeen: () => set({ hasSeenWelcome: true }),
  resetWelcome: () => set({ hasSeenWelcome: false }),
  setThemeMode: (themeMode) => set({ themeMode })
}))
