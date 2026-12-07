import { describe, expect, it } from 'vitest'
import * as shape from '../src/connect-shapes.js'
import { id, now, owner, row } from './fixtures.js'
import { deviceRow, ticketRow } from './connect-fixtures.js'

describe('Connect response contracts', () => {
  it('copies and freezes tickets, candidates, statuses and public device metadata', () => {
    expect(Object.isFrozen(shape.ticket(ticketRow))).toBe(true)
    expect(shape.candidate({ ...ticketRow, name: 'Display' }).name).toBe('Display')
    for (const status of ['pending','approved']) expect(shape.pairingStatus({ ...ticketRow,status }).status).toBe(status)
    for (const state of ['paired','pending','expired']) expect(shape.device({ ...deviceRow,state }).state).toBe(state)
    expect(shape.device({ ...deviceRow,state:'revoked',revoked_at:now,last_seen_at:now },owner).revokedAt).toBe(now)
    expect(shape.device(deviceRow).ownerId).toBe(owner)
    expect(shape.code('abcd-ef23')).toBe('ABCDEF23')
  })
  it.each([
    { ...ticketRow,code:'01IOABCD' }, { ...ticketRow,code:'x'.repeat(30) },
    { ...ticketRow,pollAfterMs:1000 }, { ...ticketRow,pollAfterMs:11000 }, { ...ticketRow,pollAfterMs:2000.5 },
    { ...ticketRow,expiresAt:'2026-02-30T00:00:00Z' }, { ...ticketRow,id:'invalid' },
  ])('rejects malformed tickets', value => { expect(()=>shape.ticket(value)).toThrow() })
  it('rejects invalid candidate, status, state and identity boundaries', () => {
    expect(()=>shape.candidate({ ...ticketRow,name:'x'.repeat(201) })).toThrow()
    expect(()=>shape.pairingStatus({ ...ticketRow,status:'paired' })).toThrow()
    expect(()=>shape.device(deviceRow,id(2))).toThrow()
    expect(()=>shape.device({ ...deviceRow,state:'online' })).toThrow()
    expect(()=>shape.device({ ...deviceRow,revoked_at:now })).toThrow()
    expect(()=>shape.device({ ...deviceRow,state:'revoked' })).toThrow()
    expect(()=>shape.credential('not-a-credential')).toThrow()
    expect(shape.credential('oculyr_device_v1_'+'A'.repeat(43)).length>43).toBe(true)
  })
  it('validates summary types, modes, scalar types and bounded text', () => {
    expect(shape.scriptSummary(row(),owner).defaultMode).toBe('manual')
    expect(shape.scriptSummary({ ...row(),text_type:'song',default_mode:'bpm' },owner).textType).toBe('song')
    for (const patch of [{text_type:'text'},{default_mode:'bpm'},{default_mode:'invalid'},
      {favourite:1},{title:''},{description:'x'.repeat(4001)},{owner_id:id(2)}]) {
      expect(()=>shape.scriptSummary({ ...row(),...patch },owner)).toThrow()
    }
    expect(()=>shape.scriptSummary({ ...row(),text_type:'song',default_mode:'time' },owner)).toThrow()
  })
  it('checks keyset pages, ordering, uniqueness, bounds and cursors', () => {
    const read=(value:unknown)=>shape.device(value,owner)
    expect(shape.page({items:[],nextCursor:null},read,null).items).toEqual([])
    expect(shape.page({items:[deviceRow],nextCursor:deviceRow.id},read,id(1)).nextCursor).toBe(deviceRow.id)
    for(const value of [
      {items:null,nextCursor:null},{items:Array.from({length:101},()=>deviceRow),nextCursor:null},
      {items:[deviceRow,deviceRow],nextCursor:null},{items:[],nextCursor:id(1)},
      {items:[deviceRow],nextCursor:id(2)},
    ]) expect(()=>shape.page(value,read,null)).toThrow()
    expect(()=>shape.page({items:[deviceRow],nextCursor:null},read,id(99))).toThrow()
  })
})
