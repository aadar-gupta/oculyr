import { describe, expect, it } from 'vitest'
import config from '../vite.config.js'

describe('Live production minification policy', () => {
  it('uses bounded conservative compression without property mangling or a newer browser target', () => {
    expect(config).toMatchObject({
      build: {
        manifest: true,
        minify: 'terser',
        terserOptions: {
          compress: { passes: 3, unsafe: false },
          mangle: { properties: false },
          maxWorkers: 2,
        },
      },
    })
    expect(config).not.toHaveProperty('build.target')
  })
})
