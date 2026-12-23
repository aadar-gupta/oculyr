import { test } from './fixtures.js'
import { hierarchyCases } from './hierarchy-cases.js'

test.use({ launchOptions: { args: ['--enable-spatial-navigation'] } })
hierarchyCases()
