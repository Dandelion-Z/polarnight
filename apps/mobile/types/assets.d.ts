// Metro 会把图片解析成模块 id（number），这里补上声明，
// 避免在没有生成 expo-env.d.ts 的环境下 `tsc --noEmit` 报错。
declare module '*.png' {
  const source: number
  export default source
}

declare module '*.jpg' {
  const source: number
  export default source
}

declare module '*.webp' {
  const source: number
  export default source
}
