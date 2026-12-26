import type { CSSProperties } from 'react'
import { BRAND } from '@oculyr/shared-types'

export type Surroundings = 'light' | 'dark'

// Application-owned emission presets, not opaque backgrounds or hardware brightness.
// Keep raw colors at this theme boundary; components consume named semantic roles.
export const LIVE_PALETTES = {
  light: {
    foreground: '#F5F7FA',
    secondary: '#BFC5CE',
    accent: BRAND.palette.neuralMint,
    border: '#8994A5',
    pressed: '#355047',
    artworkOpacity: '1',
    material: {
      idleFill: '#1D302B',
      gradientStep1: '#305045',
      gradientStep2: '#283f39',
      gradientStep3: '#273834',
      gradientStep4: '#161D27',
      glowTint: BRAND.palette.neuralMint,
    },
  },
  dark: {
    foreground: '#bcd1c8',
    secondary: '#9aada4',
    accent: '#82cdb0',
    border: '#50685b',
    pressed: '#293f32',
    artworkOpacity: '0.72',
    material: {
      idleFill: '#12211D',
      gradientStep1: '#243730',
      gradientStep2: '#1d2c28',
      gradientStep3: '#17211e',
      gradientStep4: '#101715',
      glowTint: '#82cdb0',
    },
  },
} as const

export function surroundingsStyle(surroundings: Surroundings): CSSProperties {
  const palette = LIVE_PALETTES[surroundings]
  return {
    '--uit-color-text-primary': palette.foreground,
    '--uit-color-text-secondary': palette.secondary,
    '--uit-color-icon-primary': palette.foreground,
    '--uit-color-icon-secondary': palette.secondary,
    '--uit-color-text-accent': palette.accent,
    '--uit-color-icon-accent': palette.accent,
    '--uit-color-control-active': palette.accent,
    '--uit-color-border-primary': palette.border,
    '--uit-color-interactive-fill-pressed': palette.pressed,
    '--live-artwork-opacity': palette.artworkOpacity,
    '--live-bubble': palette.material.idleFill,
  } as CSSProperties
}
