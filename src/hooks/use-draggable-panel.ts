import type { CSSProperties, Ref } from 'vue'

export interface DraggablePanelOptions {
  /** 面板初始 x 坐标（px），默认 100 */
  initialX?: number
  /** 面板初始 y 坐标（px），默认 100 */
  initialY?: number
  /** 是否限制面板拖出视口边界 */
  bounds?: boolean
}

/**
 * 可拖拽面板 hook：面板定位 style 绑根节点，只有按住 headerRef 所在标题栏才能拖动；
 * 两个 ref 由调用方用 useTemplateRef（或 ref()）绑定到模板元素后传入
 */
export function useDraggablePanel(
  panelRef: Ref<HTMLElement | null>,
  headerRef: Ref<HTMLElement | null>,
  options: DraggablePanelOptions = {},
) {
  const { initialX = 100, initialY = 100, bounds = true } = options

  const { x, y } = useDraggable(panelRef, {
    initialValue: { x: initialX, y: initialY },
    // 拖拽句柄是标题栏；ref 挂载后才赋值，useEventListener 会在其变化后自动重绑事件
    handle: headerRef,
    // 拖动时阻止默认行为，避免触摸设备上触发页面滚动/文本选中
    preventDefault: true,
    // 拖拽过程把坐标钳制在视口内（x 下限减去面板宽度，保证右缘不出屏）
    onMove(pos) {
      if (!bounds)
        return
      const width = panelRef.value?.offsetWidth ?? 0
      const height = panelRef.value?.offsetHeight ?? 0
      pos.x = Math.min(Math.max(pos.x, 8 - width), window.innerWidth - 8)
      pos.y = Math.min(Math.max(pos.y, 0), window.innerHeight - height)
    },
  })

  // 直接绑定到面板根节点的定位 style
  const style = computed<CSSProperties>(() => ({
    position: 'fixed',
    left: `${x.value}px`,
    top: `${y.value}px`,
  }))

  return { x, y, style }
}
