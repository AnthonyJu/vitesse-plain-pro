/*
 * vue3-slide-verify 补充声明：
 * 包内 index.d.ts 只声明了具名类型（SlideVerify/SlideVerifyInstance 等），
 * 没有 `export default`，运行时实际是 default export（dist 产物 `export { SlideVerify as default }`），
 * 此处补上默认导出声明，让 `import SlideVerify from 'vue3-slide-verify'` 类型可用
 */
import type { SlideVerifyInstance } from 'vue3-slide-verify'

declare module 'vue3-slide-verify' {
  const component: typeof import('vue3-slide-verify')['SlideVerify']
  export default component
}

export type { SlideVerifyInstance }
