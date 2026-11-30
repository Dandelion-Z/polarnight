// Metro 配置：Expo SDK 58 已内置 monorepo 支持（自动识别根 npm Workspaces、
// 从根 node_modules 解析依赖、跟随 workspace 软链），因此这里不做 watchFolders
// 或 nodeModulesPaths 的手动重写，也保持 package exports 解析开启。
const { getDefaultConfig } = require('expo/metro-config')

module.exports = getDefaultConfig(__dirname)
