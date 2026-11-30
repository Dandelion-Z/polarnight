import { useMutation, useQueryClient } from '@tanstack/react-query'

import type { AllowedAvatarMimeType } from './avatar'
import { avatarUploadFileName } from './avatar'
import { writeProfileCache } from './profile-cache'
import { getApiClient } from '@/lib/api-client'

export type AvatarUploadInput = {
  /** 相册返回的本地文件地址 */
  uri: string
  mimeType: AllowedAvatarMimeType
}

/**
 * React Native 的 multipart 文件字段：RN 的 FormData 接受 `{ uri, name, type }` 描述本地文件，
 * 而浏览器只接受 Blob，因此这个对象必须在移动端构造，不能放进共享包。
 */
export function buildAvatarFormData(input: AvatarUploadInput): FormData {
  const form = new FormData()
  form.append('avatar', {
    uri: input.uri,
    name: avatarUploadFileName(input.mimeType),
    type: input.mimeType
  } as unknown as Blob)
  return form
}

/** 上传头像：服务端返回更新后的完整资料，直接写入查询缓存 */
export function useUploadAvatarMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: AvatarUploadInput) => {
      const profile = await getApiClient().profile.uploadAvatar(buildAvatarFormData(input))
      writeProfileCache(queryClient, profile)
      return profile
    }
  })
}

/** 恢复默认头像：服务端清空 avatarUrl 并删除文件，同样写回缓存 */
export function useRemoveAvatarMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async () => {
      const profile = await getApiClient().profile.deleteAvatar()
      writeProfileCache(queryClient, profile)
      return profile
    }
  })
}
