import { useMemo } from 'react'
import {
  ContainerMaterial, ContainerMaterialLayer, CornerRadius, LayerPlacement,
  RoundedRectangleShapeProvider, VisualState, AnimationDurations, createLayer, createTransition,
} from '@wearables-ui-toolkit/mrbd'
import type { CanvasLayerDrawParams } from '@wearables-ui-toolkit/mrbd'
import { BRAND } from '@oculyr/shared-types'

class MintFocusStroke extends ContainerMaterialLayer {
  #width: number | null = null

  constructor() {
    super('oculyr-focus-stroke', LayerPlacement.FOREGROUND, {
      sortOrder: 100,
      supportsDiscretePartialFocus: false,
      alphaForState: state => state === VisualState.FOCUSED || state === VisualState.PRESSED ? 1 : 0,
    })
  }

  protected paint(ctx: CanvasRenderingContext2D, params: CanvasLayerDrawParams, alpha: number): void {
    if (this.#width === null) {
      const hairline = Number.parseFloat(getComputedStyle(ctx.canvas).getPropertyValue('--uit-spacing-2xs'))
      if (!Number.isFinite(hairline) || hairline <= 0) return
      this.#width = hairline / 2
    }
    ctx.save()
    ctx.globalAlpha *= alpha
    ctx.lineWidth = this.#width
    ctx.strokeStyle = getComputedStyle(ctx.canvas).getPropertyValue('--uit-color-text-accent').trim() || BRAND.palette.neuralMint
    ctx.stroke(params.getInsetStrokePath(this.#width))
    ctx.restore()
  }

  clone(): this { return new MintFocusStroke() as this }
}

export function createLiveMaterial() {
  return new ContainerMaterial({
    layers: [
      createLayer('oculyr-bubble', LayerPlacement.BACKGROUND,
        () => ({ background: 'var(--live-bubble)' }), { sortOrder: 0 }),
      createLayer('oculyr-press', LayerPlacement.BACKGROUND,
        (state, animated) => ({
          background: 'var(--uit-color-interactive-fill-pressed)',
          opacity: state === VisualState.PRESSED ? 1 : 0,
          transition: animated ? createTransition('opacity', AnimationDurations.CONTAINER_STATE_CHANGE) : 'none',
        }), {
          sortOrder: 50,
        }),
      new MintFocusStroke(),
    ],
  })
}

export function useLiveMaterial() {
  return useMemo(() => createLiveMaterial(), [])
}

export function useLiveShape(radius = CornerRadius.XSMALL) {
  return useMemo(() => new RoundedRectangleShapeProvider(radius), [radius])
}

