#!/usr/bin/env node
import { spawn, spawnSync, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..')
const BACKEND_DIR = path.join(REPO_ROOT, 'backend')
const FRONTEND_DIR = path.join(REPO_ROOT, 'frontend')
const SCRATCH_ROOT = path.join(REPO_ROOT, '.scratch', 'verify-majal-wifi')
const RUNS_ROOT = path.join(SCRATCH_ROOT, 'runs')
const EVIDENCE_ROOT = path.join(SCRATCH_ROOT, 'evidence')
const LATEST_RUN_FILE = path.join(SCRATCH_ROOT, 'latest-run.txt')

function parseArgs(argv) {
  const command = argv[0]
  const flags = {}
  for (let i = 1; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token.startsWith('--')) continue
    const eqIndex = token.indexOf('=')
    if (eqIndex !== -1) {
      flags[token.slice(2, eqIndex)] = token.slice(eqIndex + 1)
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      flags[token.slice(2)] = argv[i + 1]
      i += 1
    } else {
      flags[token.slice(2)] = 'true'
    }
  }
  return { command, flags }
}

function parseDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return {}
  const values = {}
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/)
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const idx = line.indexOf('=')
    if (idx === -1) continue
    const key = line.slice(0, idx).trim()
    let val = line.slice(idx + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    values[key] = val
  }
  return values
}

function getGitRev() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return 'unknown'
  }
}

function isPortListening(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host })
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => {
      socket.destroy()
      resolve(false)
    })
  })
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function killPidTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  if (!isPidAlive(pid)) return false
  if (process.platform === 'win32') {
    const res = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
    })
    return res.status === 0
  }
  try {
    process.kill(pid, 'SIGTERM')
    return true
  } catch {
    return false
  }
}

function withVerifySchema(databaseUrl) {
  const url = new URL(databaseUrl)
  url.searchParams.set('schema', 'verify')
  return url.toString()
}

function runToolSync(cwd, bin, args, envOverrides = {}) {
  const res =
    process.platform === 'win32'
      ? spawnSync('cmd.exe', ['/d', '/s', '/c', bin, ...args], {
          cwd,
          stdio: 'inherit',
          env: { ...process.env, ...envOverrides },
        })
      : spawnSync(bin, args, {
          cwd,
          stdio: 'inherit',
          env: { ...process.env, ...envOverrides },
        })
  if (res.status !== 0) {
    throw new Error(`Command failed in ${cwd}: ${bin} ${args.join(' ')}`)
  }
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 5000)
  try {
    const res = await fetch(url, { ...options, signal: controller.signal })
    const text = await res.text()
    let body = null
    try {
      body = JSON.parse(text)
    } catch {
      body = text
    }
    return { ok: res.ok, status: res.status, body }
  } catch (err) {
    return { ok: false, status: 0, error: String(err) }
  } finally {
    clearTimeout(timeout)
  }
}

async function waitForReady(checkFn, timeoutMs, intervalMs = 500) {
  const deadline = Date.now() + timeoutMs
  let lastResult = null
  while (Date.now() < deadline) {
    lastResult = await checkFn()
    if (lastResult.ready) return lastResult
    await new Promise((r) => setTimeout(r, intervalMs))
  }
  return lastResult ?? { ready: false, reason: 'Timed out' }
}

function resolveRunId(flags) {
  if (flags['run-id']) return flags['run-id']
  if (fs.existsSync(LATEST_RUN_FILE)) {
    const latest = fs.readFileSync(LATEST_RUN_FILE, 'utf8').trim()
    if (latest) return latest
  }
  return null
}

function stateFilePath(runId) {
  return path.join(RUNS_ROOT, runId, 'state.json')
}

async function handleLaunch(flags) {
  const runId = flags['run-id'] || `run-${Date.now()}`
  const apiPort = Number(flags['api-port'] || 5191)
  const uiPort = Number(flags['ui-port'] || 5192)
  const skipDbSetup = flags['skip-db-setup'] === 'true'
  const resetDb = flags['reset-db'] === 'true'
  const rebuild = flags['rebuild'] === 'true'
  const detach = flags['detach'] === 'true'

  if (await isPortListening(apiPort)) {
    console.error(
      JSON.stringify({
        ok: false,
        error: `API port ${apiPort} is already in use. Pass --api-port <port> or clean up the existing run.`,
      })
    )
    process.exit(1)
  }
  if (await isPortListening(uiPort)) {
    console.error(
      JSON.stringify({
        ok: false,
        error: `UI port ${uiPort} is already in use. Pass --ui-port <port> or clean up the existing run.`,
      })
    )
    process.exit(1)
  }

  const backendEnvFile = path.join(BACKEND_DIR, '.env')
  if (!fs.existsSync(backendEnvFile)) {
    console.error(
      JSON.stringify({
        ok: false,
        error: 'backend/.env is missing. Copy backend/.env.example to backend/.env first.',
      })
    )
    process.exit(1)
  }

  const backendEnv = parseDotEnv(backendEnvFile)
  const baseDatabaseUrl = process.env.DATABASE_URL || backendEnv.DATABASE_URL
  if (!baseDatabaseUrl) {
    console.error(
      JSON.stringify({
        ok: false,
        error: 'DATABASE_URL is missing in process.env and backend/.env.',
      })
    )
    process.exit(1)
  }

  const verifyDbUrl = withVerifySchema(baseDatabaseUrl)
  const dbEnv = { DATABASE_URL: verifyDbUrl }

  if (resetDb) {
    const parsedSchema = new URL(verifyDbUrl).searchParams.get('schema')
    if (parsedSchema !== 'verify') {
      console.error(
        JSON.stringify({
          ok: false,
          error: `Refusing --reset-db because schema is "${parsedSchema}" instead of "verify".`,
        })
      )
      process.exit(1)
    }
    runToolSync(BACKEND_DIR, 'npx', ['prisma', 'migrate', 'reset', '--force', '--skip-seed'], dbEnv)
  }

  if (!skipDbSetup || resetDb) {
    runToolSync(BACKEND_DIR, 'npm', ['run', 'db:generate'], dbEnv)
    runToolSync(BACKEND_DIR, 'npm', ['run', 'db:migrate:deploy'], dbEnv)
    runToolSync(BACKEND_DIR, 'npm', ['run', 'db:seed'], dbEnv)
  }

  const backendEntry = path.join(BACKEND_DIR, 'dist', 'server.js')
  if (rebuild || !fs.existsSync(backendEntry)) {
    runToolSync(BACKEND_DIR, 'npm', ['run', 'build'])
  }

  const viteBin = path.join(FRONTEND_DIR, 'node_modules', 'vite', 'bin', 'vite.js')
  if (!fs.existsSync(viteBin)) {
    console.error(
      JSON.stringify({
        ok: false,
        error: 'frontend/node_modules/vite/bin/vite.js not found. Run npm run install:all first.',
      })
    )
    process.exit(1)
  }

  const runDir = path.join(RUNS_ROOT, runId)
  const evidenceDir = path.join(EVIDENCE_ROOT, runId)
  fs.mkdirSync(runDir, { recursive: true })
  fs.mkdirSync(evidenceDir, { recursive: true })

  const backendLogPath = path.join(runDir, 'backend.log')
  const frontendLogPath = path.join(runDir, 'frontend.log')
  const outboxPath = path.join(runDir, 'outbox.jsonl')
  const backendOut = fs.openSync(backendLogPath, 'a')
  const frontendOut = fs.openSync(frontendLogPath, 'a')

  const apiUrl = `http://127.0.0.1:${apiPort}`
  const uiUrl = `http://127.0.0.1:${uiPort}`

  const backendProc = spawn(process.execPath, [backendEntry], {
    cwd: BACKEND_DIR,
    detached: detach,
    stdio: ['ignore', backendOut, backendOut],
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(apiPort),
      FRONTEND_URL: uiUrl,
      DATABASE_URL: verifyDbUrl,
      MOCK_MIKROTIK: 'true',
      MOCK_WIREGUARD: 'true',
      MOCK_EMAIL: 'true',
      EMAIL_OUTBOX_PATH: outboxPath,
      BACHS_SUCCESS_URL: '',
      BACHS_CANCEL_URL: '',
    },
  })
  if (detach) backendProc.unref()

  const frontendProc = spawn(
    process.execPath,
    [viteBin, '--host', '127.0.0.1', '--port', String(uiPort), '--strictPort'],
    {
      cwd: FRONTEND_DIR,
      detached: detach,
      stdio: ['ignore', frontendOut, frontendOut],
      env: {
        ...process.env,
        VITE_API_URL: `${apiUrl}/api`,
      },
    }
  )
  if (detach) frontendProc.unref()

  fs.closeSync(backendOut)
  fs.closeSync(frontendOut)

  const readiness = await waitForReady(async () => {
    if (!isPidAlive(backendProc.pid)) {
      return { ready: false, reason: 'Backend process exited early' }
    }
    if (!isPidAlive(frontendProc.pid)) {
      return { ready: false, reason: 'Frontend process exited early' }
    }
    const health = await fetchJson(`${apiUrl}/health`)
    if (!health.ok || health.body?.status !== 'OK') {
      return { ready: false, reason: `Waiting on ${apiUrl}/health` }
    }
    const routers = await fetchJson(`${apiUrl}/api/public/routers`)
    if (!routers.ok) {
      return { ready: false, reason: `Waiting on DB via ${apiUrl}/api/public/routers` }
    }
    const ui = await fetchJson(`${uiUrl}/`)
    if (!ui.ok) {
      return { ready: false, reason: `Waiting on ${uiUrl}/` }
    }
    return { ready: true }
  }, 30000)

  if (!readiness.ready) {
    killPidTree(backendProc.pid)
    killPidTree(frontendProc.pid)
    console.error(
      JSON.stringify(
        {
          ok: false,
          error: `Startup failed: ${readiness.reason}`,
          backendLog: backendLogPath,
          frontendLog: frontendLogPath,
        },
        null,
        2
      )
    )
    process.exit(1)
  }

  const state = {
    runId,
    apiPort,
    uiPort,
    apiUrl,
    uiUrl,
    dbSchema: 'verify',
    outboxPath,
    supervisorPid: detach ? null : process.pid,
    backendPid: backendProc.pid,
    frontendPid: frontendProc.pid,
    playwrightSession: `verify-${runId}`,
    gitRev: getGitRev(),
    mockBoundaries: {
      mikrotik: true,
      wireguard: true,
      email: true,
      payments: false,
    },
    startedAt: new Date().toISOString(),
    runDir,
    evidenceDir,
    backendLog: backendLogPath,
    frontendLog: frontendLogPath,
  }

  fs.writeFileSync(stateFilePath(runId), JSON.stringify(state, null, 2))
  fs.writeFileSync(LATEST_RUN_FILE, runId)
  console.log('VERIFY_ENV_READY')
  console.log(JSON.stringify({ ok: true, ...state }, null, 2))

  if (!detach) {
    const shutdown = () => {
      killPidTree(backendProc.pid)
      killPidTree(frontendProc.pid)
      process.exit(0)
    }
    process.on('SIGINT', shutdown)
    process.on('SIGTERM', shutdown)
    await new Promise(() => {})
  }
}

function loadActiveState(flags) {
  const runId = resolveRunId(flags)
  if (!runId || !fs.existsSync(stateFilePath(runId))) {
    console.error(
      JSON.stringify({
        ok: false,
        error: 'No active verification run found. Launch one first with verify-env.mjs launch.',
      })
    )
    process.exit(1)
  }
  return JSON.parse(fs.readFileSync(stateFilePath(runId), 'utf8'))
}

async function handleDoctor(flags) {
  const state = loadActiveState(flags)
  const backendEnv = parseDotEnv(path.join(BACKEND_DIR, '.env'))
  const currentGitRev = getGitRev()

  const checks = {
    backendProcessAlive: isPidAlive(state.backendPid),
    frontendProcessAlive: isPidAlive(state.frontendPid),
    gitRevMatches: currentGitRev === state.gitRev,
    apiHealthOk: false,
    dbUsable: false,
    adminAuthOk: false,
    postgresHealthy: false,
    uiServingOk: false,
  }

  const health = await fetchJson(`${state.apiUrl}/health`)
  checks.apiHealthOk = health.ok && health.body?.status === 'OK'

  const routers = await fetchJson(`${state.apiUrl}/api/public/routers`)
  checks.dbUsable = routers.ok

  const ui = await fetchJson(`${state.uiUrl}/`)
  checks.uiServingOk = ui.ok

  if (backendEnv.ADMIN_EMAIL && backendEnv.ADMIN_PASSWORD) {
    const login = await fetchJson(`${state.apiUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: backendEnv.ADMIN_EMAIL,
        password: backendEnv.ADMIN_PASSWORD,
      }),
    })
    const token = login.body?.data?.token
    checks.adminAuthOk = Boolean(login.ok && token)
    if (token) {
      const adminHealth = await fetchJson(`${state.apiUrl}/api/admin/health`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      checks.postgresHealthy = Boolean(
        adminHealth.ok &&
          (adminHealth.body?.postgres?.status === 'ok' ||
            adminHealth.body?.data?.postgres?.status === 'ok')
      )
    }
  }

  const ok =
    checks.backendProcessAlive &&
    checks.frontendProcessAlive &&
    checks.apiHealthOk &&
    checks.dbUsable &&
    checks.adminAuthOk &&
    checks.postgresHealthy &&
    checks.uiServingOk

  const report = {
    ok,
    runId: state.runId,
    apiUrl: state.apiUrl,
    uiUrl: state.uiUrl,
    dbSchema: state.dbSchema,
    outboxPath: state.outboxPath,
    playwrightSession: state.playwrightSession,
    evidenceDir: state.evidenceDir,
    launchedGitRev: state.gitRev,
    currentGitRev,
    mockBoundaries: state.mockBoundaries,
    checks,
  }

  console.log(JSON.stringify(report, null, 2))
  process.exit(ok ? 0 : 1)
}

function handleCleanup(flags) {
  const runId = resolveRunId(flags)
  if (!runId || !fs.existsSync(stateFilePath(runId))) {
    console.log(
      JSON.stringify({
        ok: true,
        message: 'No active verification run state found to clean up.',
      })
    )
    return
  }

  const state = JSON.parse(fs.readFileSync(stateFilePath(runId), 'utf8'))

  const backendKilled = killPidTree(state.backendPid)
  const frontendKilled = killPidTree(state.frontendPid)
  const supervisorKilled = state.supervisorPid ? killPidTree(state.supervisorPid) : false

  if (process.platform === 'win32') {
    spawnSync('cmd.exe', ['/d', '/s', '/c', 'playwright-cli', `-s=${state.playwrightSession}`, 'close'], {
      cwd: REPO_ROOT,
      stdio: 'ignore',
    })
  } else {
    spawnSync('playwright-cli', [`-s=${state.playwrightSession}`, 'close'], {
      cwd: REPO_ROOT,
      stdio: 'ignore',
    })
  }

  if (fs.existsSync(state.runDir)) {
    fs.rmSync(state.runDir, { recursive: true, force: true })
  }
  if (fs.existsSync(LATEST_RUN_FILE)) {
    const latest = fs.readFileSync(LATEST_RUN_FILE, 'utf8').trim()
    if (latest === runId) {
      fs.rmSync(LATEST_RUN_FILE, { force: true })
    }
  }

  const evidenceExists = fs.existsSync(state.evidenceDir)
  const evidenceFiles = evidenceExists ? fs.readdirSync(state.evidenceDir) : []

  console.log(
    JSON.stringify(
      {
        ok: true,
        runId,
        backendKilled,
        frontendKilled,
        supervisorKilled,
        scratchRemoved: !fs.existsSync(state.runDir),
        evidenceDir: state.evidenceDir,
        evidenceExists,
        evidenceFiles,
      },
      null,
      2
    )
  )
}

function handleLastEmail(flags) {
  const state = loadActiveState(flags)
  if (!state.outboxPath || !fs.existsSync(state.outboxPath)) {
    console.error(JSON.stringify({ ok: false, error: 'No emails captured yet' }))
    process.exit(1)
  }

  const lines = fs
    .readFileSync(state.outboxPath, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  if (lines.length === 0) {
    console.error(JSON.stringify({ ok: false, error: 'No emails captured yet' }))
    process.exit(1)
  }

  const latest = JSON.parse(lines[lines.length - 1])
  console.log(JSON.stringify({ ok: true, count: lines.length, email: latest }, null, 2))
}

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2))
  if (command === 'launch') {
    await handleLaunch(flags)
  } else if (command === 'doctor') {
    await handleDoctor(flags)
  } else if (command === 'last-email') {
    handleLastEmail(flags)
  } else if (command === 'cleanup') {
    handleCleanup(flags)
  } else {
    console.error(
      'Usage: node verify-env.mjs <launch|doctor|last-email|cleanup> [--run-id <id>] [--api-port <port>] [--ui-port <port>] [--skip-db-setup] [--reset-db] [--rebuild]'
    )
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: String(err) }))
  process.exit(1)
})
