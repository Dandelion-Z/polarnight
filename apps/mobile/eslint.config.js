// Expo 官方 ESLint 配置（React / React Native / hooks 规则）。
// 根仓库的 eslint.config.mjs 忽略 apps/mobile，移动端使用这份配置单独检查。
const { defineConfig } = require('eslint/config')
const expoConfig = require('eslint-config-expo/flat')

module.exports = defineConfig([expoConfig, { ignores: ['dist/*', '.expo/*'] }])
