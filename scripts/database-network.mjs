import { spawn } from 'node:child_process'
import { networkInterfaces } from 'node:os'
import { createConnection } from 'node:net'

export function loopbackListeners(output, port) {
  const names = output.split('\n').filter(line => line.startsWith('n')).map(line => line.slice(1))
  return names.length > 0 && names.every(name => name === `127.0.0.1:${port}` || name === `[::1]:${port}`)
}

function connects(host, port) {
  return new Promise(resolve => {
    const socket = createConnection({ host, port })
    const finish = value => { socket.destroy(); resolve(value) }
    socket.setTimeout(700)
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
    socket.once('timeout', () => finish(false))
  })
}

export async function verifyHostPort(port, bindings, env) {
  const mappedToLoopback = bindings.every(binding => ['127.0.0.1','::1'].includes(binding.HostIp))
  if (process.platform === 'darwin') {
    // Docker Desktop's VM mapping is not the macOS listening address.
    const listeners = await new Promise((resolve, reject) => {
      const child = spawn('/usr/sbin/lsof', ['-nP','-F','n',`-iTCP:${port}`,'-sTCP:LISTEN'],
        { env, stdio: ['ignore','pipe','ignore'] })
      let output = ''
      child.stdout.on('data', chunk => { output += chunk })
      child.on('error', reject)
      child.on('close', code => resolve(code === 0 && loopbackListeners(output, port)))
    })
    if (!listeners) throw new Error(`Port ${port} has no verified loopback-only macOS listener.`)
  } else if (!mappedToLoopback) {
    throw new Error(`Port ${port} is published outside loopback.`)
  }
  if (!await connects('127.0.0.1', port)) throw new Error(`Local test port ${port} is unavailable.`)
  const interfaces = Object.entries(networkInterfaces()).flatMap(([name, addresses]) =>
    (addresses ?? []).filter(address => !address.internal).map(address =>
      address.family === 'IPv6' && address.address.startsWith('fe80:') ? `${address.address}%${name}` : address.address))
  const hosts = [...new Set(interfaces)]
  if (hosts.length > 64) throw new Error('Too many interfaces to verify local database isolation.')
  const results = await Promise.all(hosts.map(async host => ({ host, reachable: await connects(host, port) })))
  if (results.some(result => result.reachable)) throw new Error(`Port ${port} is reachable on a non-loopback host interface.`)
  console.log(`Verified port ${port}: loopback available; ${hosts.length} non-loopback interface probes refused.`)
}
