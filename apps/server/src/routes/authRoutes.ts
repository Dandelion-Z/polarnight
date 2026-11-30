import { Router } from 'express'
import {
  listSessionsHandler,
  login,
  logout,
  refresh,
  register,
  revokeSessionHandler
} from '../controllers/authController'
import { requireAuth } from '../middleware/authMiddleware'
import { loginRateLimit, refreshRateLimit, registerRateLimit } from '../middleware/rateLimit'

export const authRouter = Router()

authRouter.post('/register', registerRateLimit, register)
authRouter.post('/login', loginRateLimit, login)
authRouter.post('/refresh', refreshRateLimit, refresh)
authRouter.post('/logout', logout)

// 设备管理：需登录，只能看到 / 撤销自己的 Session
authRouter.get('/sessions', requireAuth, listSessionsHandler)
authRouter.delete('/sessions/:sessionId', requireAuth, revokeSessionHandler)
