import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  BUILD_PROFILE_ENV,
  DEVELOPMENT_BUILD_PROFILES,
  LOCKED_CLEARTEXT_PROFILES,
  resolveBuildProfile,
  shouldAllowAndroidCleartext
} from '../app.config'

describe('resolveBuildProfile', () => {
  it('自定义变量优先于 EAS_BUILD_PROFILE', () => {
    assert.equal(
      resolveBuildProfile({ buildProfile: 'preview', easBuildProfile: 'development' }),
      'preview'
    )
  })

  it('自定义变量为空时回退到 EAS_BUILD_PROFILE', () => {
    assert.equal(
      resolveBuildProfile({ buildProfile: '  ', easBuildProfile: 'production' }),
      'production'
    )
    assert.equal(resolveBuildProfile({}), '')
  })

  it('变量名与 eas.json 约定一致', () => {
    assert.equal(BUILD_PROFILE_ENV, 'POLARNIGHT_BUILD_PROFILE')
  })
})

describe('shouldAllowAndroidCleartext', () => {
  it('开发构建配置开启明文 HTTP', () => {
    for (const profile of DEVELOPMENT_BUILD_PROFILES) {
      assert.equal(shouldAllowAndroidCleartext({ buildProfile: profile }), true, profile)
      assert.equal(shouldAllowAndroidCleartext({ easBuildProfile: profile }), true, profile)
    }
  })

  it('preview / production 强制关闭，覆盖变量也无法开启', () => {
    for (const profile of LOCKED_CLEARTEXT_PROFILES) {
      assert.equal(shouldAllowAndroidCleartext({ buildProfile: profile }), false, profile)
      assert.equal(
        shouldAllowAndroidCleartext({ buildProfile: profile, override: '1' }),
        false,
        `${profile} override=1`
      )
      assert.equal(
        shouldAllowAndroidCleartext({ buildProfile: profile, override: 'true' }),
        false,
        `${profile} override=true`
      )
      assert.equal(
        shouldAllowAndroidCleartext({ buildProfile: profile, appEnv: 'development' }),
        false,
        `${profile} appEnv=development`
      )
    }
  })

  it('自定义 Profile 优先于 EAS_BUILD_PROFILE', () => {
    assert.equal(
      shouldAllowAndroidCleartext({
        buildProfile: 'production',
        easBuildProfile: 'development',
        override: '1'
      }),
      false
    )
    assert.equal(
      shouldAllowAndroidCleartext({ buildProfile: 'development', easBuildProfile: 'production' }),
      true
    )
  })

  it('开发配置允许显式关闭', () => {
    assert.equal(shouldAllowAndroidCleartext({ buildProfile: 'development', override: '0' }), false)
    assert.equal(
      shouldAllowAndroidCleartext({ buildProfile: 'development:device', override: 'false' }),
      false
    )
  })

  it('本机构建（无 Profile）跟随 appEnv，production 关闭且不可覆盖开启', () => {
    assert.equal(shouldAllowAndroidCleartext({ appEnv: 'production' }), false)
    assert.equal(shouldAllowAndroidCleartext({ appEnv: 'production', override: '1' }), false)
    assert.equal(shouldAllowAndroidCleartext({ appEnv: 'development' }), true)
    assert.equal(shouldAllowAndroidCleartext({}), true)
    assert.equal(shouldAllowAndroidCleartext({ override: '0' }), false)
  })

  it('未登记的 Profile 按关闭处理', () => {
    assert.equal(shouldAllowAndroidCleartext({ buildProfile: 'unknown', override: '1' }), false)
    assert.equal(shouldAllowAndroidCleartext({ easBuildProfile: 'staging' }), false)
  })
})
