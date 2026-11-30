import { Platform } from 'react-native'

/** 平台判断集中在这里，业务代码不要直接读 Platform.OS */
export const isIOS = Platform.OS === 'ios'
export const isAndroid = Platform.OS === 'android'
export const isWeb = Platform.OS === 'web'

/** 用于样式与行为差异的简短平台名 */
export const platformName: 'ios' | 'android' | 'web' | 'other' = isIOS
  ? 'ios'
  : isAndroid
    ? 'android'
    : isWeb
      ? 'web'
      : 'other'
