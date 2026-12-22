import { test } from './fixtures.js'
import { libraryActivationCases } from './library-activation-cases.js'

test.use({ launchOptions: { args: ['--enable-spatial-navigation'] } })
libraryActivationCases()
