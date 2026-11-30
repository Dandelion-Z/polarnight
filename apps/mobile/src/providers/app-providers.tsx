import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { StatusBar } from 'expo-status-bar'

import { ConversationCacheSync } from '@/conversations/conversation-cache-sync'
import { AuthProvider } from './auth-provider'
import { SocketProvider } from './socket-provider'

/**
 * 全局 Provider 组合：TanStack Query + 状态栏。
 *
 * QueryClient 放在模块作用域内，保证热重载时不会反复重建缓存。
 */
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
      refetchOnWindowFocus: false
    },
    mutations: {
      retry: 0
    }
  }
})

export function AppProviders({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <SocketProvider>
          <ConversationCacheSync />
          <StatusBar style="light" />
          {children}
        </SocketProvider>
      </AuthProvider>
    </QueryClientProvider>
  )
}
