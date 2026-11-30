import type { ConfigContext, ExpoConfig } from 'expo/config'

/**
 * Expo 动态配置。
 *
 * 静态配置放在 `app.json`，这里只做“按构建配置调整原生参数”：
 * Android 的 `usesCleartextTraffic` 只对开发构建开启，避免生产包默认允许明文 HTTP。
 *
 * 注意：Expo 会把本文件转译后在项目根目录执行，因此**不能** import 项目内的其它
 * TS 模块（会报 `Cannot find module './src/...'`）；判定逻辑因此内联在这里，
 * 并由 `test/native-build.test.ts` 直接导入本文件的具名导出来测试。
 */

/** eas.json 里每个 Build Profile 通过 `env.POLARNIGHT_BUILD_PROFILE` 显式声明自身类型 */
export const BUILD_PROFILE_ENV = 'POLARNIGHT_BUILD_PROFILE'

/** EAS CLI 自带、在云构建时注入的兜底变量（本地手动验证时也可能用到） */
export const EAS_PROFILE_ENV = 'EAS_BUILD_PROFILE'

export const DEVELOPMENT_BUILD_PROFILES = ['development', 'development:device'] as const

/** 这些 Profile 一律禁止明文 HTTP，连 `EXPO_PUBLIC_ALLOW_CLEARTEXT=1` 也不能打开 */
export const LOCKED_CLEARTEXT_PROFILES = ['preview', 'production'] as const

export const CLEARTEXT_OVERRIDE_ENV = 'EXPO_PUBLIC_ALLOW_CLEARTEXT'

export interface CleartextDecisionInput {
  /** 由 eas.json 的 profile env 注入（优先） */
  buildProfile?: string | null
  /** EAS CLI 兜底注入 */
  easBuildProfile?: string | null
  /** 应用环境：development / preview / production */
  appEnv?: string | null
  /** 显式覆盖：'1'/'true' 强制开启，'0'/'false' 强制关闭 */
  override?: string | null
}

function parseBooleanOverride(value: string | null | undefined): boolean | null {
  if (value === null || value === undefined) {
    return null
  }

  const normalized = value.trim().toLowerCase()

  if (normalized === '1' || normalized === 'true' || normalized === 'yes') {
    return true
  }

  if (normalized === '0' || normalized === 'false' || normalized === 'no') {
    return false
  }

  return null
}

/** 解析生效的构建 Profile：自定义变量优先，其次 EAS CLI 的 EAS_BUILD_PROFILE */
export function resolveBuildProfile(input: {
  buildProfile?: string | null
  easBuildProfile?: string | null
}): string {
  const custom = (input.buildProfile ?? '').trim()

  if (custom) {
    return custom
  }

  return (input.easBuildProfile ?? '').trim()
}

/**
 * 是否允许 Android 明文 HTTP：
 * - `preview` / `production` Profile（以及生产环境的本机构建）**强制关闭**，覆盖变量无效；
 * - `development` / `development:device` Profile 开启，可用 `EXPO_PUBLIC_ALLOW_CLEARTEXT=0` 关闭；
 * - 未声明 Profile 的本机构建跟随 `EXPO_PUBLIC_APP_ENV`：production 关闭，其余开启；
 * - 未知 Profile 按关闭处理（安全默认）。
 */
export function shouldAllowAndroidCleartext(input: CleartextDecisionInput): boolean {
  const profile = resolveBuildProfile({
    buildProfile: input.buildProfile,
    easBuildProfile: input.easBuildProfile
  })
  const appEnv = (input.appEnv ?? 'development').trim()

  if ((LOCKED_CLEARTEXT_PROFILES as readonly string[]).includes(profile)) {
    return false
  }

  // 没有 Profile 的本地生产构建同样不允许明文
  if (!profile && appEnv === 'production') {
    return false
  }

  if (profile && !(DEVELOPMENT_BUILD_PROFILES as readonly string[]).includes(profile)) {
    // 未登记的 Profile（例如拼写错误的 preview 变体）不允许明文
    return false
  }

  const override = parseBooleanOverride(input.override)

  if (override !== null) {
    return override
  }

  return true
}

export default function dynamicConfig({ config }: ConfigContext): ExpoConfig {
  const allowCleartext = shouldAllowAndroidCleartext({
    buildProfile: process.env[BUILD_PROFILE_ENV] ?? null,
    easBuildProfile: process.env[EAS_PROFILE_ENV] ?? null,
    appEnv: process.env.EXPO_PUBLIC_APP_ENV ?? null,
    override: process.env[CLEARTEXT_OVERRIDE_ENV] ?? null
  })

  const plugins = (config.plugins ?? []).map((plugin) => {
    const isBuildProperties =
      plugin === 'expo-build-properties' ||
      (Array.isArray(plugin) && plugin[0] === 'expo-build-properties')

    if (!isBuildProperties) {
      return plugin
    }

    const options =
      Array.isArray(plugin) && typeof plugin[1] === 'object' && plugin[1] !== null
        ? (plugin[1] as Record<string, unknown>)
        : {}
    const android =
      typeof options.android === 'object' && options.android !== null
        ? (options.android as Record<string, unknown>)
        : {}

    const entry: [string, Record<string, unknown>] = [
      'expo-build-properties',
      {
        ...options,
        android: { ...android, usesCleartextTraffic: allowCleartext }
      }
    ]

    return entry
  })

  return {
    ...(config as ExpoConfig),
    plugins
  }
}
