import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { fontSize, palette, radius, spacing } from '@/config/theme'

type CardProps = {
  title?: string
  children: ReactNode
}

/** 信息卡片：与设计无关的基础容器，后续可替换为更完整的组件库 */
export function Card({ title, children }: CardProps): React.JSX.Element {
  return (
    <View style={styles.card}>
      {title ? <Text style={styles.title}>{title}</Text> : null}
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    padding: spacing.lg,
    gap: spacing.sm,
    marginBottom: spacing.md
  },
  title: {
    color: palette.textMuted,
    fontSize: fontSize.caption,
    letterSpacing: 1,
    textTransform: 'uppercase'
  }
})
