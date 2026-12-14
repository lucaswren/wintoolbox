import test from 'node:test'
import assert from 'node:assert/strict'
import { createRunner } from '../src/composables/actionRunner.js'
import { mergeModuleStatus } from '../src/composables/moduleStatus.js'
import { appendBoundedLog, MAX_LOG_LINES } from '../src/composables/logBuffer.js'
import { useAppState } from '../src/composables/useAppState.js'

globalThis.ElMessage = { info() {}, success() {}, warning() {}, error() {} }
globalThis.ElMessageBox = { async confirm() {} }

test('pending operations expose running and checking phases before success', async () => {
  const operation = {}
  const busy = { value: false }
  let finishWrite, finishCheck
  const write = new Promise((resolve) => {
    finishWrite = resolve
  })
  const check = new Promise((resolve) => {
    finishCheck = resolve
  })
  const run = createRunner({ busy, operation, appendLog() {}, refresh: () => check })
  const promise = run(() => write, 'done')
  assert.equal(operation.phase, 'running')
  assert.equal(busy.value, true)
  finishWrite()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(operation.phase, 'verifying')
  assert.equal(busy.value, true)
  finishCheck()
  assert.equal(await promise, true)
  assert.equal(operation.phase, 'completed')
  assert.equal(operation.detail, 'done')
  assert.equal(busy.value, false)
})

test('unknown or failed checks remain a persistent warning instead of success', async () => {
  for (const refresh of [
    async () => ({ riskPortsUnknown: true }),
    async () => {
      throw Error('offline')
    },
  ]) {
    const operation = {}
    const run = createRunner({
      busy: { value: false },
      operation,
      getModule: () => 'firewall',
      appendLog() {},
      refresh,
    })
    assert.equal(await run(async () => {}, 'done'), true)
    assert.equal(operation.phase, 'warning')
    assert.notEqual(operation.detail, 'done')
  }
})

test('partial write failure remains visible after a successful state check', async () => {
  const operation = {}
  const run = createRunner({
    busy: { value: false },
    operation,
    appendLog() {},
    refresh: async () => ({}),
  })
  assert.equal(
    await run(async () => {
      throw Error('port 445 failed')
    }, 'done'),
    false,
  )
  assert.equal(operation.phase, 'failed')
  assert.match(operation.detail, /445/)
})

test('partial failure triggers state verification and releases busy', async () => {
  const busy = { value: false }
  let refreshed = 0
  const run = createRunner({
    busy,
    appendLog() {},
    async refresh() {
      refreshed++
    },
  })
  assert.equal(
    await run(async () => {
      throw new Error('service restart failed')
    }, 'success'),
    false,
  )
  assert.equal(refreshed, 1)
  assert.equal(busy.value, false)
})

test('full confirmation and failure details remain in logs without duplicate result toasts', async () => {
  const logs = []
  const operation = {}
  const original = globalThis.ElMessage
  let toasts = 0
  globalThis.ElMessage = {
    ...original,
    success() {
      toasts++
    },
    warning() {
      toasts++
    },
    error() {
      toasts++
    },
  }
  try {
    const run = createRunner({
      busy: { value: false },
      operation,
      appendLog: (line) => logs.push(line),
      refresh: async () => {
        throw Error('verification details')
      },
    })
    await run(
      async () => {
        throw Error('full provider details\nsecond line')
      },
      'done',
      {
        confirm: 'full confirmation text',
      },
    )
    assert.equal(operation.phase, 'failed')
    assert.ok(logs.some((line) => line.includes('full confirmation text')))
    assert.ok(
      logs.some(
        (line) =>
          line.includes('full provider details\nsecond line') &&
          line.includes('verification details'),
      ),
    )
    assert.equal(toasts, 0)
    await run(async () => {}, 'short success', { skipRefresh: true })
    assert.equal(operation.phase, 'completed')
    assert.ok(logs.includes('short success'))
    assert.equal(toasts, 0)
  } finally {
    globalThis.ElMessage = original
  }
})
test('cancelled confirmation performs no write or refresh', async () => {
  globalThis.ElMessageBox.confirm = async () => {
    throw new Error('cancel')
  }
  let calls = 0
  const run = createRunner({
    busy: { value: false },
    appendLog() {},
    async refresh() {
      calls++
    },
  })
  await run(
    async () => {
      calls++
    },
    'success',
    { confirm: 'confirm' },
  )
  assert.equal(calls, 0)
  globalThis.ElMessageBox.confirm = async () => {}
})
test('module refresh preserves unrelated state and unknowns', () => {
  const previous = { rdpPort: 3389, updateDisabled: true }
  const next = mergeModuleStatus(
    previous,
    { rdpPort: 0, updateDisabled: false, updateUnknown: true },
    'update',
  )
  assert.equal(next.rdpPort, 3389)
  assert.equal(next.updateUnknown, true)
})
test('long sessions retain the newest log entries', () => {
  const lines = []
  for (let i = 0; i < MAX_LOG_LINES + 50; i++) appendBoundedLog(lines, String(i))
  assert.equal(lines.length, MAX_LOG_LINES)
  assert.equal(lines[0], '50')
})

test('operation verifies its original module after navigation', async () => {
  let active = 'rdp'
  let checked
  const run = createRunner({
    busy: { value: false },
    appendLog() {},
    getModule: () => active,
    async refresh(_showLog, module) {
      checked = module
    },
  })
  await run(async () => {
    active = 'account'
    throw new Error('partial failure')
  }, 'success')
  assert.equal(checked, 'rdp')
})

test('successful status refresh exposes collection time to the header', async () => {
  const previousWindow = globalThis.window
  globalThis.window = {
    go: { ui: { App: { GetStatus: async () => ({ accounts: [], warnings: [] }) } } },
  }
  try {
    const app = useAppState({ appendLog() {} })
    await app.refresh()
    assert.match(app.updatedAt.all, /\d{2}:\d{2}:\d{2}/)
    assert.equal(app.loading.value, false)
  } finally {
    globalThis.window = previousWindow
  }
})

test('overlapping refreshes keep results from different modules', async () => {
  const previousWindow = globalThis.window
  const finish = {}
  globalThis.window = {
    go: {
      ui: {
        App: {
          GetModuleStatus: (module) =>
            new Promise((resolve) => {
              finish[module] = resolve
            }),
        },
      },
    },
  }
  try {
    const app = useAppState({ appendLog() {} })
    const rdp = app.refresh(false, false, false, 'rdp')
    const update = app.refresh(false, false, false, 'update')
    finish.update({ updateDisabled: true, warnings: [] })
    await update
    assert.equal(app.loading.value, true)
    finish.rdp({ rdpPort: 3390, warnings: [] })
    await rdp
    assert.equal(app.state.updateDisabled, true)
    assert.equal(app.state.rdpPort, 3390)
    assert.equal(app.loading.value, false)
  } finally {
    globalThis.window = previousWindow
  }
})

test('a full refresh preserves a newer module refresh', async () => {
  const previousWindow = globalThis.window
  let finishAll
  globalThis.window = {
    go: {
      ui: {
        App: {
          GetStatus: () =>
            new Promise((resolve) => {
              finishAll = resolve
            }),
          GetModuleStatus: async () => ({ rdpPort: 3390, warnings: [] }),
        },
      },
    },
  }
  try {
    const app = useAppState({ appendLog() {} })
    const all = app.refresh()
    await app.refresh(false, false, false, 'rdp')
    finishAll({ rdpPort: 3389, updateDisabled: true, accounts: [], warnings: [] })
    await all
    assert.equal(app.state.rdpPort, 3390)
    assert.equal(app.state.updateDisabled, true)
  } finally {
    globalThis.window = previousWindow
  }
})

test('account rename selects new name before refresh and preserves input on failure or cancellation', async () => {
  const { useSystemActions } = await import('../src/composables/useSystemActions.js')
  const { api } = await import('../src/api/index.js')
  const original = api.renameAccount
  const confirm = globalThis.ElMessageBox.confirm
  try {
    for (const mode of ['success', 'failure', 'cancel']) {
      const form = { accUser: 'OldName', accNewName: ' NewName ' }
      let writes = 0
      let refreshes = 0
      api.renameAccount = async (user, name) => {
        writes++
        assert.equal(user, 'OldName')
        assert.equal(name, 'NewName')
        if (mode === 'failure') throw Error('access denied')
      }
      globalThis.ElMessageBox.confirm = async () => {
        if (mode === 'cancel') throw Error('cancel')
      }
      const actions = useSystemActions({
        busy: { value: false },
        form,
        state: { accounts: [{ name: 'OldName' }] },
        appendLog() {},
        getModule: () => 'account',
        refresh: async () => {
          refreshes++
          assert.equal(form.accUser, mode === 'success' ? 'NewName' : 'OldName')
          return { accounts: [{ name: form.accUser }] }
        },
      })
      assert.equal(await actions.onAccRename(), mode === 'success')
      assert.equal(writes, mode === 'cancel' ? 0 : 1)
      assert.equal(refreshes, mode === 'cancel' ? 0 : 1)
      assert.equal(form.accNewName, mode === 'success' ? '' : ' NewName ')
    }
  } finally {
    api.renameAccount = original
    globalThis.ElMessageBox.confirm = confirm
  }
})

test('all account writes abort if selection or list identity changes during confirmation', async () => {
  const { useSystemActions } = await import('../src/composables/useSystemActions.js')
  const confirm = globalThis.ElMessageBox.confirm
  const previous = globalThis.window
  let writes = 0
  globalThis.window = {
    go: {
      ui: {
        App: new Proxy(
          {},
          {
            get: () => () => {
              writes++
            },
          },
        ),
      },
    },
  }
  try {
    for (const name of ['onAccPass', 'onAccRename', 'onAccEnabled', 'onAccAdmin']) {
      for (const sameName of [true, false]) {
        const form = { accUser: 'A', accPass1: 'mock', accPass2: 'mock', accNewName: 'C' }
        const state = { accounts: [{ name: 'A' }, { name: 'B' }] }
        const operation = {}
        globalThis.ElMessageBox.confirm = async () => {
          if (sameName) state.accounts = [{ name: 'A' }]
          else form.accUser = 'B'
        }
        const actions = useSystemActions({
          busy: { value: false },
          form,
          state,
          operation,
          appendLog() {},
          getModule: () => 'account',
          refresh: async () => state,
        })
        await actions[name](true)
        assert.equal(operation.phase, 'failed')
        assert.equal(writes, 0)
      }
    }
  } finally {
    globalThis.ElMessageBox.confirm = confirm
    globalThis.window = previous
  }
})
test('invalid delay or port cannot silently become an integer', async () => {
  const { normalizePort } = await import('../src/composables/actionRunner.js')
  const { useSystemActions } = await import('../src/composables/useSystemActions.js')
  for (const value of [null, undefined, '', -1, 8080.9, 65536])
    assert.equal(normalizePort(value), 0)
  assert.equal(normalizePort('443'), 443)
  const original = globalThis.ElMessageBox.confirm
  let confirmations = 0
  globalThis.ElMessageBox.confirm = async () => {
    confirmations++
    throw Error('cancel')
  }
  try {
    for (const powerDelay of [0.5, null, undefined, -1, 604801, 0, 604800]) {
      const a = useSystemActions({ form: { powerDelay }, busy: { value: false } })
      a.onShutdown()
      await Promise.resolve()
      a.onRestart()
      await Promise.resolve()
    }
    assert.equal(confirmations, 4)
  } finally {
    globalThis.ElMessageBox.confirm = original
  }
})
test('known contradictory readback never reports success', async () => {
  const operation = {}
  for (const actual of [false, true]) {
    const run = createRunner({
      busy: { value: false },
      operation,
      appendLog() {},
      getModule: () => 'defender',
      refresh: async () => ({ defenderDisabled: actual }),
    })
    await run(async () => {}, 'done', { verify: (s) => s.defenderDisabled === true })
    assert.equal(operation.phase, actual ? 'completed' : 'warning')
  }
})
test('read failures are isolated by module and recover on retry', async () => {
  const previous = globalThis.window
  const bridge = {
    GetStatus: async () => {
      throw Error('offline')
    },
    GetModuleStatus: async () => ({ defenderDisabled: true, defenderUnknown: false }),
  }
  globalThis.window = { go: { ui: { App: bridge } } }
  try {
    const app = useAppState({ appendLog() {} })
    const first = app.refresh()
    assert.equal(app.phases.defender, 'loading')
    await assert.rejects(first)
    assert.equal(app.phases.defender, 'failed')
    assert.equal(app.state.defenderUnknown, true)
    await app.refresh(false, false, false, 'defender')
    assert.equal(app.phases.defender, 'ready')
    assert.equal(app.phases.update, 'failed')
    bridge.GetModuleStatus = bridge.GetStatus
    await assert.rejects(app.refresh(false, false, false, 'defender'))
    assert.equal(app.phases.defender, 'failed')
    assert.equal(app.state.defenderDisabled, true)
  } finally {
    globalThis.window = previous
  }
})
