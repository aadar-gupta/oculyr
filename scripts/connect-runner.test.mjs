import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const runner=fileURLToPath(new URL('./connect.mjs',import.meta.url))
for(const args of [['--remote'],['--db-url','postgresql://example.invalid/postgres'],
  ['--project-ref','remote-project'],['--env-file','private.env']]){
  test(`Connect runner refuses caller target ${args[0]}`,()=>{
    const result=spawnSync(process.execPath,['--',runner,...args],{
      encoding:'utf8',timeout:5000,env:{PATH:process.env.PATH},
    })
    assert.notEqual(result.status,0)
    assert.match(result.stderr,/accept no remote targets/)
    assert.doesNotMatch(result.stdout,/Local database:/)
  })
}
