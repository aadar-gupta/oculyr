import type { CSSProperties } from 'react'
import { BRAND } from '@oculyr/shared-types'

export type Surroundings = 'light' | 'dark'

// Application-owned emission presets, not opaque backgrounds or hardware brightness.
// Keep raw colors at this theme boundary; components consume named semantic roles.
export const LIVE_PALETTES = {
  light: {
    foreground: '#f6fff9',
    secondary: '#c6d8ce',
    accent: BRAND.palette.neuralMint,
    border: '#728b7e',
    pressed: '#3b594b',
    artworkOpacity: '1',
    material: {
      idleFill: '#293532',
      gradientStep1: '#3b5b4c',
      gradientStep2: '#2f4a3d',
      gradientStep3: '#20362b',
      gradientStep4: '#15281f',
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
      idleFill: '#16221e',
      gradientStep1: '#263e32',
      gradientStep2: '#1f3429',
      gradientStep3: '#17261e',
      gradientStep4: '#101c16',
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
