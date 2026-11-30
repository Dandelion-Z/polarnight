import { useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import type { TextInputProps } from 'react-native'
import { fontSize, palette, radius, spacing } from '@/config/theme'
import { togglePasswordVisibility } from '@/auth/form'

type TextFieldProps = {
  label: string
  value: string
  onChangeText: (value: string) => void
  error?: string | null
  /** 密码输入：默认隐藏，右侧提供「显示 / 隐藏」切换 */
  secret?: boolean
  editable?: boolean
} & Pick<
  TextInputProps,
  | 'placeholder'
  | 'autoCapitalize'
  | 'autoComplete'
  | 'autoCorrect'
  | 'keyboardType'
  | 'textContentType'
  | 'returnKeyType'
  | 'onSubmitEditing'
  | 'maxLength'
>

/**
 * 统一输入框：标签 + 输入 + 错误提示。
 * 密码框自带可见性切换，输入值始终是明文状态（由调用方保管）。
 */
export function TextField({
  label,
  value,
  onChangeText,
  error = null,
  secret = false,
  editable = true,
  ...inputProps
}: TextFieldProps): React.JSX.Element {
  const [visible, setVisible] = useState(false)
  const hidden = secret && !visible

  return (
    <View style={styles.wrapper}>
      <Text style={styles.label}>{label}</Text>

      <View style={[styles.inputRow, error ? styles.inputRowError : null]}>
        <TextInput
          {...inputProps}
          value={value}
          onChangeText={onChangeText}
          editable={editable}
          secureTextEntry={hidden}
          placeholderTextColor={palette.textMuted}
          selectionColor={palette.accent}
          style={styles.input}
        />

        {secret ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={visible ? '隐藏密码' : '显示密码'}
            hitSlop={8}
            onPress={() => setVisible((current) => togglePasswordVisibility(current))}
            style={styles.toggle}
          >
            <Text style={styles.toggleText}>{visible ? '隐藏' : '显示'}</Text>
          </Pressable>
        ) : null}
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: spacing.lg
  },
  label: {
    color: palette.textMuted,
    fontSize: fontSize.caption,
    letterSpacing: 1,
    marginBottom: spacing.xs,
    textTransform: 'uppercase'
  },
  inputRow: {
    alignItems: 'center',
    backgroundColor: palette.surface,
    borderColor: palette.border,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    paddingHorizontal: spacing.md
  },
  inputRowError: {
    borderColor: palette.danger
  },
  input: {
    color: palette.text,
    flex: 1,
    fontSize: fontSize.body,
    paddingVertical: spacing.md
  },
  toggle: {
    paddingLeft: spacing.sm
  },
  toggleText: {
    color: palette.accent,
    fontSize: fontSize.caption,
    fontWeight: '600'
  },
  error: {
    color: palette.danger,
    fontSize: fontSize.caption,
    marginTop: spacing.xs
  }
})
