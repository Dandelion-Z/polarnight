/**
 * 统一主题入口：颜色、间距、圆角、字号。
 * 目前只提供暗色一套（Polar Night 的默认观感），后续可扩展浅色并做跟随系统切换。
 */

export const palette = {
  background: '#0B1220',
  surface: '#151E2E',
  surfaceMuted: '#1D2839',
  border: '#26324A',
  text: '#E8EDF7',
  textMuted: '#8FA0BC',
  accent: '#5B8DEF',
  accentSoft: '#1E2C48',
  success: '#3FB27F',
  warning: '#E0A33E',
  danger: '#E05C5C'
} as const

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32
} as const

export const radius = {
  sm: 8,
  md: 12,
  lg: 18,
  pill: 999
} as const

export const fontSize = {
  caption: 12,
  body: 15,
  subtitle: 17,
  title: 22,
  display: 30
} as const

export const theme = { palette, spacing, radius, fontSize } as const

export type Theme = typeof theme
