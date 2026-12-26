import { describe, expect, it } from 'vitest'
import { LIVE_PALETTES, surroundingsStyle } from '../src/live-palette.js'

function luminance(hex: string) {
  const channels = [1, 3, 5].map(offset => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722
}

describe('Live surroundings palettes', () => {
  for (const mode of ['light', 'dark'] as const) {
    const palette = LIVE_PALETTES[mode]
    it(`${mode} keeps the heading and cue legible with simulated ambient light`, () => {
      // Linear additive model only. Actual optical transmission needs device testing.
      for (const ambient of [0, 0.04, 0.10]) {
        for (const colour of [palette.foreground, palette.accent]) {
          const emitted = Math.min(1, luminance(colour) + ambient)
          expect((emitted + 0.05) / (ambient + 0.05)).toBeGreaterThanOrEqual(3)
        }
      }
    })
    it(`${mode} has a monotonically falling material focus ramp`, () => {
      const levels = [palette.material.gradientStep1, palette.material.gradientStep2,
        palette.material.gradientStep3, palette.material.gradientStep4].map(luminance)
      for (let index = 1; index < levels.length; index++) expect(levels[index - 1]).toBeGreaterThan(levels[index]!)
    })
    it(`${mode} keeps normal and supporting foregrounds distinct from authored fills`, () => {
      for (const text of [palette.foreground, palette.secondary]) {
        for (const fill of [palette.material.idleFill, palette.material.gradientStep1, palette.pressed]) {
          expect((luminance(text) + 0.05) / (luminance(fill) + 0.05)).toBeGreaterThanOrEqual(4.5)
        }
      }
    })
    it(`${mode} maps text, icons, controls and material roles together without replacing the window`, () => {
      const roles = surroundingsStyle(mode)
      expect(roles).toMatchObject({
        '--uit-color-text-primary': palette.foreground,
        '--uit-color-icon-primary': palette.foreground,
        '--uit-color-text-secondary': palette.secondary,
        '--uit-color-icon-secondary': palette.secondary,
        '--uit-color-control-active': palette.accent,
        '--uit-color-text-accent': palette.accent,
        '--uit-color-icon-accent': palette.accent,
        '--live-bubble': palette.material.idleFill,
      })
      expect(roles).not.toHaveProperty('--uit-color-background-window')
    })
  }
  it('dark surroundings lower every authored emitted color role', () => {
    for (const key of ['foreground', 'secondary', 'accent', 'border', 'pressed'] as const) {
      expect(luminance(LIVE_PALETTES.dark[key])).toBeLessThan(luminance(LIVE_PALETTES.light[key]))
    }
    for (const key of ['idleFill', 'gradientStep1', 'gradientStep2', 'gradientStep3', 'gradientStep4', 'glowTint'] as const) {
      expect(luminance(LIVE_PALETTES.dark.material[key])).toBeLessThan(luminance(LIVE_PALETTES.light.material[key]))
    }
  })
})
