import * as ImagePicker from 'expo-image-picker'

import { inferAvatarMimeType } from './avatar'

/** 相册选择结果：取消或没有权限时返回对应状态，由界面决定提示文案 */
export type AvatarPickResult =
  | {
      status: 'picked'
      uri: string
      mimeType: string | null
      fileSize: number | null
      width: number | null
      height: number | null
    }
  | { status: 'cancelled' }
  | { status: 'denied' }

/**
 * 从系统相册选择一张图片。
 *
 * - 用户取消：`cancelled`，不提示错误；
 * - 用户拒绝相册权限：`denied`，由界面提示去设置里开启；
 * - iOS 使用系统照片选择器（PHPicker）时无需权限弹窗，Android 13+ 由系统接管。
 */
export async function pickAvatarFromLibrary(): Promise<AvatarPickResult> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
  if (!permission.granted) {
    return { status: 'denied' }
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: false,
    allowsMultipleSelection: false,
    // 原图交给服务端压缩，避免客户端二次损失质量
    quality: 1,
    exif: false
  })

  if (result.canceled) {
    return { status: 'cancelled' }
  }

  const asset = result.assets[0]
  if (!asset?.uri) {
    return { status: 'cancelled' }
  }

  return {
    status: 'picked',
    uri: asset.uri,
    mimeType: inferAvatarMimeType(asset.mimeType, asset.uri),
    fileSize: asset.fileSize ?? null,
    width: asset.width ?? null,
    height: asset.height ?? null
  }
}
