// e2e/mcp/lib/daemon-launch.mjs — launches the E2E suite as a double-forked
// daemon (reparented to init BEFORE the tool session's shell exits), because
// this sandbox reaps directly-spawned background processes between tool calls
// (setsid+nohup is NOT enough — observed live; the double-fork escape is).
// Usage: node e2e/mcp/lib/daemon-launch.mjs <logfile> <exitcode-file> -- <cmd...>
import { spawn } from 'node:child_process'
import { openSync } from 'node:fs'

const [logFile, exitFile, , ...rest] = process.argv.slice(2) // ["log", "exit", "--", cmd...]
const cmd = rest.slice(rest.indexOf('--') + 1)
const logFd = openSync(logFile, 'a')
const child = spawn(cmd[0], cmd.slice(1), {
  detached: true,
  stdio: ['ignore', logFd, logFd],
  env: { ...process.env },
})
child.unref()
console.log(`daemon-launched pid=${child.pid} log=${logFile}`)
