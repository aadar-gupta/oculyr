import { createContext } from 'react'

export type TimingStage = 'dial' | 'tap' | 'advanced' | 'options'
export interface TimingHelpState { path: string; stage: TimingStage }

export const HelpContext = createContext<{
  timing: TimingHelpState
  setTiming: (state: TimingHelpState) => void
}>({ timing: { path: '', stage: 'dial' }, setTiming: () => undefined })
