import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ALLOWED_AVATAR_MIME_TYPES,
  MAX_AVATAR_BYTES,
  MIN_AVATAR_EDGE,
  avatarUploadFileName,
  inferAvatarMimeType,
  resolveAvatarUrl,
  validateAvatarCandidate
} from '../src/profile/avatar'

test('合法的 JPEG / PNG / WebP 候选图片通过校验', () => {
  for (const mimeType of ALLOWED_AVATAR_MIME_TYPES) {
    const result = validateAvatarCandidate({
      mimeType,
      fileSize: 1024,
      width: MIN_AVATAR_EDGE,
      height: MIN_AVATAR_EDGE
    })

    assert.deepEqual(result, { ok: true, mimeType })
  }
})

test('缺少 mimeType 时按文件后缀推断格式', () => {
  assert.equal(inferAvatarMimeType(null, 'file:///tmp/photo.PNG'), 'image/png')
  assert.equal(inferAvatarMimeType(undefined, 'file:///tmp/photo.webp?x=1'), 'image/webp')
  // iOS 常返回 image/jpg，统一成 image/jpeg
  assert.equal(inferAvatarMimeType('image/jpg', null), 'image/jpeg')
  assert.equal(inferAvatarMimeType(null, 'file:///tmp/archive.gif'), null)
})

test('不支持的格式被拒绝，且提示包含可选格式', () => {
  const result = validateAvatarCandidate({
    mimeType: 'image/gif',
    fileSize: 1024,
    width: 256,
    height: 256
  })

  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.message : '', /JPG、PNG、WebP/)
})

test('无法识别格式时给出独立提示', () => {
  const result = validateAvatarCandidate({
    mimeType: null,
    uri: 'file:///tmp/unknown',
    fileSize: 1024,
    width: 256,
    height: 256
  })

  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.message : '', /无法识别图片格式/)
})

test('超过 5MB 被拒绝', () => {
  const result = validateAvatarCandidate({
    mimeType: 'image/jpeg',
    fileSize: MAX_AVATAR_BYTES + 1,
    width: 512,
    height: 512
  })

  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.message : '', /5MB/)
})

test('小于 128×128 被拒绝，等于边界值通过', () => {
  const tooSmall = validateAvatarCandidate({
    mimeType: 'image/png',
    fileSize: 1024,
    width: 127,
    height: 256
  })
  assert.equal(tooSmall.ok, false)
  assert.match(tooSmall.ok === false ? tooSmall.message : '', /128×128/)

  const edge = validateAvatarCandidate({
    mimeType: 'image/png',
    fileSize: 1024,
    width: 128,
    height: 128
  })
  assert.equal(edge.ok, true)
})

test('尺寸或大小未知时不做否定判断（交给服务端）', () => {
  const result = validateAvatarCandidate({
    mimeType: 'image/webp',
    fileSize: null,
    width: null,
    height: null
  })

  assert.equal(result.ok, true)
})

test('上传文件名与格式匹配', () => {
  assert.equal(avatarUploadFileName('image/jpeg'), 'avatar.jpg')
  assert.equal(avatarUploadFileName('image/png'), 'avatar.png')
  assert.equal(avatarUploadFileName('image/webp'), 'avatar.webp')
})

test('相对头像地址拼接到 API 基址，基址末尾斜杠被规范化', () => {
  assert.equal(
    resolveAvatarUrl('/uploads/avatars/a.webp', 'http://192.168.1.5:3000/'),
    'http://192.168.1.5:3000/uploads/avatars/a.webp'
  )
  assert.equal(
    resolveAvatarUrl('/uploads/avatars/a.webp', 'https://api.example.com'),
    'https://api.example.com/uploads/avatars/a.webp'
  )
})

test('绝对地址原样使用，空值与不可识别地址返回 null（展示默认头像）', () => {
  assert.equal(
    resolveAvatarUrl('https://cdn.example.com/a.webp', 'https://api.example.com'),
    'https://cdn.example.com/a.webp'
  )
  assert.equal(resolveAvatarUrl(null, 'https://api.example.com'), null)
  assert.equal(resolveAvatarUrl('   ', 'https://api.example.com'), null)
  assert.equal(resolveAvatarUrl('avatars/a.webp', 'https://api.example.com'), null)
  assert.equal(resolveAvatarUrl('/uploads/avatars/a.webp', ''), null)
})
