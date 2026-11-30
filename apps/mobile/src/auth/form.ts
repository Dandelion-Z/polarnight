import { ApiError } from '@polarnight/api-client'
import { graphemeLength } from '@polarnight/shared-utils'
import type { RegisterRequest } from '@polarnight/shared-types'

/**
 * 认证表单的纯逻辑：输入校验、错误文案、提交防重。
 *
 * 与 UI 分离，便于单元测试（组件本身在 `src/components/auth/` 与路由页面里）。
 * 校验规则与服务端保持一致（见 apps/server/src/controllers/authController.ts）：
 * - username：3～20 位，仅小写字母、数字、下划线；
 * - password：8～128 位；
 * - nickname：1～50 个字符（按字素计数）。
 */

/** 与服务端 USERNAME_PATTERN 对齐；长度单独判断以便给出更准确的提示 */
const USERNAME_CHARSET = /^[a-z0-9_]+$/
const USERNAME_MIN_LENGTH = 3
const USERNAME_MAX_LENGTH = 20
const PASSWORD_MIN_LENGTH = 8
const PASSWORD_MAX_LENGTH = 128
const NICKNAME_MAX_GRAPHEMES = 50

export type LoginValues = {
  username: string
  password: string
}

export type RegisterValues = LoginValues & {
  nickname: string
}

export type LoginErrors = Partial<Record<keyof LoginValues, string>>
export type RegisterErrors = Partial<Record<keyof RegisterValues, string>>

export type LoginValidation =
  { ok: true; values: { username: string; password: string } } | { ok: false; errors: LoginErrors }

export type RegisterValidation =
  { ok: true; values: RegisterRequest } | { ok: false; errors: RegisterErrors }

/** 登录 / 注册共用的用户名校验 */
function validateUsername(raw: string): { username: string } | { error: string } {
  const username = raw.trim().toLowerCase()

  if (!username) {
    return { error: '请输入用户名' }
  }

  if (username.length < USERNAME_MIN_LENGTH || username.length > USERNAME_MAX_LENGTH) {
    return { error: '用户名长度需为 3～20 个字符' }
  }

  if (!USERNAME_CHARSET.test(username)) {
    return { error: '用户名只能包含英文字母、数字和下划线' }
  }

  return { username }
}

function validatePassword(raw: string): { password: string } | { error: string } {
  // 密码不做 trim：前后空格也是合法字符
  if (!raw) {
    return { error: '请输入密码' }
  }

  if (raw.length < PASSWORD_MIN_LENGTH || raw.length > PASSWORD_MAX_LENGTH) {
    return { error: '密码长度需为 8～128 个字符' }
  }

  return { password: raw }
}

export function validateLoginForm(values: LoginValues): LoginValidation {
  const errors: LoginErrors = {}

  const usernameResult = validateUsername(values.username)
  if ('error' in usernameResult) {
    errors.username = usernameResult.error
  }

  const passwordResult = validatePassword(values.password)
  if ('error' in passwordResult) {
    errors.password = passwordResult.error
  }

  if (errors.username || errors.password) {
    return { ok: false, errors }
  }

  return {
    ok: true,
    values: {
      username: (usernameResult as { username: string }).username,
      password: (passwordResult as { password: string }).password
    }
  }
}

export function validateRegisterForm(values: RegisterValues): RegisterValidation {
  const errors: RegisterErrors = {}

  const usernameResult = validateUsername(values.username)
  if ('error' in usernameResult) {
    errors.username = usernameResult.error
  }

  const passwordResult = validatePassword(values.password)
  if ('error' in passwordResult) {
    errors.password = passwordResult.error
  }

  const nickname = values.nickname.trim()
  if (!nickname) {
    errors.nickname = '请输入昵称'
  } else if (graphemeLength(nickname) > NICKNAME_MAX_GRAPHEMES) {
    errors.nickname = '昵称长度不能超过 50 个字符'
  }

  if (errors.username || errors.password || errors.nickname) {
    return { ok: false, errors }
  }

  return {
    ok: true,
    values: {
      username: (usernameResult as { username: string }).username,
      password: (passwordResult as { password: string }).password,
      nickname
    }
  }
}

/**
 * 把接口错误转成可以直接展示的中文文案。
 *
 * 只根据状态码与业务错误码判断，绝不拼接请求内容，避免把凭证带进界面。
 */
export function describeAuthError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.isNetworkError) {
      return '无法连接服务器，请检查网络后重试'
    }
    switch (error.status) {
      case 400:
        return error.message || '提交的信息不符合要求'
      case 401:
        return '用户名或密码错误'
      case 409:
        return '该用户名已被占用，请换一个'
      case 429:
        return '尝试过于频繁，请稍后再试'
      default:
        if (error.isServerError) {
          return '服务器暂时不可用，请稍后重试'
        }
        return error.message || '操作失败，请稍后重试'
    }
  }

  if (error instanceof Error && error.message) {
    return error.message
  }

  return '操作失败，请稍后重试'
}

/** 密码可见性切换（抽成纯函数，方便测试） */
export function togglePasswordVisibility(visible: boolean): boolean {
  return !visible
}

/**
 * 提交防重控制器。
 *
 * 用途：用户连续点击按钮时，只允许一个任务在飞行中；
 * 第二个点击直接返回 false，不会重复发起请求。
 */
export type SubmitController = {
  readonly submitting: boolean
  submit: (task: () => Promise<void>) => Promise<boolean>
}

export function createSubmitController(): SubmitController {
  let inFlight: Promise<void> | null = null

  return {
    get submitting(): boolean {
      return inFlight !== null
    },

    async submit(task: () => Promise<void>): Promise<boolean> {
      if (inFlight) {
        return false
      }

      // 用 finally 清空，保证任务抛错后仍可再次提交
      inFlight = task().finally(() => {
        inFlight = null
      })

      await inFlight
      return true
    }
  }
}
