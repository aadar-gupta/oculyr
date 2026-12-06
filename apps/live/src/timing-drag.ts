import { STANDARD_BPM_VALUES, STANDARD_DURATION_VALUES_MS, parseBpm, parseDurationMs } from '@oculyr/shared-types'
import type { TapMode } from '@oculyr/sync'
import { dialPosition } from './timing-values.js'

// A normalized movement threshold, not a device-coordinate or timing assumption.
export const DRAG_DEADZONE_RATIO = 0.01

interface Gesture {
  id: number
  x: number
  y: number
  width: number
  value: number
  mode: TapMode
  axis: 'pending' | 'horizontal' | 'vertical'
}

export class TimingDrag {
  #gesture: Gesture | null = null
  #suppressActivation = false

  get pointerId(): number | null { return this.#gesture?.id ?? null }

  begin(id: number, x: number, y: number, width: number, value: number, mode: TapMode): boolean {
    if (this.#gesture || ![id, x, y, width].every(Number.isFinite) || width <= 0) return false
    if (mode === 'bpm') parseBpm(value)
    else parseDurationMs(value)
    this.#gesture = { id, x, y, width, value, mode, axis: 'pending' }
    this.#suppressActivation = false
    return true
  }

  move(id: number, x: number, y: number): { recognized: boolean; value: number | null } {
    const gesture = this.#gesture
    if (!gesture || id !== gesture.id || ![x, y].every(Number.isFinite)) return { recognized: false, value: null }
    const dx = x - gesture.x
    const dy = y - gesture.y
    if (gesture.axis === 'pending' && Math.max(Math.abs(dx), Math.abs(dy)) >= gesture.width * DRAG_DEADZONE_RATIO) {
      gesture.axis = Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical'
      this.#suppressActivation = true
    }
    if (gesture.axis !== 'horizontal') return { recognized: gesture.axis === 'vertical', value: null }
    const choices = gesture.mode === 'bpm' ? STANDARD_BPM_VALUES : STANDARD_DURATION_VALUES_MS
    const position = dialPosition(gesture.value, choices)
    const steps = Math.round(dx / gesture.width * (choices.length - 1))
    if (steps === 0) return { recognized: true, value: gesture.value }
    const target = (steps > 0 ? Math.floor(position) : Math.ceil(position)) + steps
    const index = Math.max(0, Math.min(choices.length - 1, target))
    return { recognized: true, value: choices[index]! }
  }

  end(id: number): boolean {
    if (this.#gesture?.id !== id) return false
    this.#gesture = null
    return true
  }

  cancel(): void {
    if (this.#gesture) this.#suppressActivation = true
    this.#gesture = null
  }

  consumeActivation(): boolean {
    const suppress = this.#suppressActivation
    this.#suppressActivation = false
    return suppress
  }

  allowKeyboardActivation(): void {
    this.cancel()
    this.#suppressActivation = false
  }
}
