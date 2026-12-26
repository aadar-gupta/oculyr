import { useContext, useMemo, useState } from 'react'
import {
  ContainerMaterial, CornerRadius, MaterialLibrary, RoundedRectangleShapeProvider,
} from '@wearables-ui-toolkit/mrbd'
import { LIVE_PALETTES } from './live-palette'
import { SurroundingsContext } from './surroundings-context'

export function useLiveMaterial(iconOnly = false) {
  const surroundings = useContext(SurroundingsContext)
  return useMemo(() => iconOnly ? new ContainerMaterial({ layers: [] })
    : MaterialLibrary.themedPrimary({ ...LIVE_PALETTES[surroundings].material, idleFill: 'transparent' }),
  [surroundings, iconOnly])
}

export function useLiveMaterials(count: number) {
  const surroundings = useContext(SurroundingsContext)
  return useMemo(() => Array.from({ length: count },
    () => MaterialLibrary.themedPrimary(LIVE_PALETTES[surroundings].material)), [surroundings, count])
}

export function useLiveRowMaterials(ids: readonly string[]) {
  const surroundings = useContext(SurroundingsContext)
  const key = ids.join(',')
  const create = (previous?: ReadonlyMap<string, ContainerMaterial>) => new Map(ids.map(id => [
    id, previous?.get(id) ?? MaterialLibrary.themedPrimary(LIVE_PALETTES[surroundings].material),
  ]))
  const [cache, setCache] = useState(() => ({ key, surroundings, rows: create() }))
  if (cache.key !== key || cache.surroundings !== surroundings) {
    const next = { key, surroundings, rows: create(cache.surroundings === surroundings ? cache.rows : undefined) }
    setCache(next)
    return next.rows
  }
  return cache.rows
}

export function useLiveShape(radius = CornerRadius.SMALL) {
  return useMemo(() => new RoundedRectangleShapeProvider(radius), [radius])
}

