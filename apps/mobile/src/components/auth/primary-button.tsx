import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { fontSize, palette, radius, spacing } from '@/config/theme'

type PrimaryButtonProps = {
  label: string
  onPress: () => void
  loading?: boolean
  disabled?: boolean
}

/** 登录 / 注册主按钮：禁用与加载态互斥，防止重复点击 */
export function PrimaryButton({
  label,
  onPress,
  loading = false,
  disabled = false
}: PrimaryButtonProps): React.JSX.Element {
  const inactive = loading || disabled

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        inactive ? styles.buttonInactive : null,
        pressed && !inactive ? styles.buttonPressed : null
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.background} size="small" />
      ) : (
        <Text style={styles.label}>{label}</Text>
      )}
    </Pressable>
  )
}

/**
 * 表单级提示条：错误用 danger、普通信息用 muted。
 * `variant` 为 `error` 时显示红框，便于用户一眼看到失败原因。
 */
export function FormMessage({
  message,
  variant = 'error'
}: {
  message: string | null
  variant?: 'error' | 'info'
}): React.JSX.Element | null {
  if (!message) {
    return null
  }

  return (
    <View style={[styles.message, variant === 'error' ? styles.messageError : styles.messageInfo]}>
      <Text style={styles.messageText}>{message}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    backgroundColor: palette.accent,
    borderRadius: radius.md,
    height: 48,
    justifyContent: 'center',
    marginTop: spacing.sm
  },
  buttonInactive: {
    opacity: 0.5
  },
  buttonPressed: {
    opacity: 0.85
  },
  label: {
    color: palette.background,
    fontSize: fontSize.subtitle,
    fontWeight: '700'
  },
  message: {
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  },
  messageError: {
    backgroundColor: 'rgba(224, 92, 92, 0.12)',
    borderColor: palette.danger
  },
  messageInfo: {
    backgroundColor: palette.surfaceMuted,
    borderColor: palette.border
  },
  messageText: {
    color: palette.text,
    fontSize: fontSize.caption,
    lineHeight: 18
  }
})
