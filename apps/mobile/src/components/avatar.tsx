import { useState } from 'react'
import { Image, StyleSheet, View, type ImageStyle, type StyleProp } from 'react-native'

import defaultAvatarSource from '../../assets/images/default-avatar.png'
import { env } from '@/config/env'
import { palette } from '@/config/theme'
import { resolveAvatarUrl } from '@/profile/avatar'

type AvatarProps = {
  /** 服务端返回的头像地址；为空时展示永夜默认头像 */
  avatarUrl?: string | null
  /** 直径，默认 72 */
  size?: number
  style?: StyleProp<ImageStyle>
}

/**
 * 全局统一头像（移动端）。
 *
 * - 有自定义头像：拼上 API 基址后加载；
 * - 没有头像，或自定义头像加载失败：回退到内置默认头像（失败只记一次，不会循环请求）；
 * - 尺寸由调用方给定的直径决定，图片填满圆形裁切。
 */
export function Avatar({ avatarUrl, size = 72, style }: AvatarProps): React.JSX.Element {
  const resolved = resolveAvatarUrl(avatarUrl, env.apiBaseUrl)
  // 只记录加载失败的地址：地址变化后自动重试，无需 effect 重置状态
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  const useCustom = resolved !== null && failedUrl !== resolved
  const source = useCustom ? { uri: resolved } : defaultAvatarSource

  return (
    <View style={[styles.frame, { width: size, height: size, borderRadius: size / 2 }, style]}>
      <Image
        source={source}
        style={styles.image}
        resizeMode="cover"
        onError={() => {
          if (useCustom) {
            setFailedUrl(resolved)
          }
        }}
        accessible={false}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    backgroundColor: palette.surfaceMuted,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border
  },
  image: {
    width: '100%',
    height: '100%'
  }
})
