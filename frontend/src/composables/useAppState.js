import { t, locale } from '../i18n/index.js'
import { reactive, ref } from 'vue'
import { api } from '../api/index.js'
import { mergeModuleStatus } from './moduleStatus.js'

const detailFail = '获取失败'

export function useAppState({ appendLog }) {
  const loading = ref(false)
  const updatedAt = reactive({})
  const phases = reactive({})
  const overviewDetailLoading = ref(false)
  const firewallRules = ref([])
  const timeZones = ref([])
  const rdpHistory = ref([])
  const rdpHistoryLoading = ref(false)
  let historySeq = 0

  let detailSeq = 0
  let statusSeq = 0
  let pendingStatus = 0
  const latestStatus = new Map()
  const statusModules = [
    'overview',
    'account',
    'rdp',
    'firewall',
    'harden',
    'defender',
    'time',
    'update',
  ]
  for (const key of statusModules) phases[key] = 'idle'
  let rulesSeq = 0
  let lastWarnings = []

  const state = reactive({
    overview: null,
    accounts: [],
    rdpEnabled: false,
    rdpPort: 3389,
    rdpAvailable: false,
    rdpNLA: false,
    rdpNLAUnknown: true,
    updateDisabled: false,
    updateHasBackup: false,
    updateUnknown: true,
    updateDetail: '',
    defenderDisabled: false,
    defenderUnknown: true,
    defenderDetail: '',
    firewallSummary: '',
    firewallDomain: '',
    firewallPrivate: '',
    firewallPublic: '',
    firewallAllOn: false,
    firewallAllOff: false,
    pingBlocked: false,
    pingIPv4Blocked: false,
    pingIPv6Blocked: false,
    pingState: 'unknown',
    riskPortsBlocked: false,
    riskPortsPartial: false,
    riskPortsUnknown: true,
    riskPortsDetail: '',
    riskPorts: [],
    timeText: '',
    timeZone: '',
    timeUnknown: true,
    ntpServer: '',
    warnings: [],
    lockoutDisabled: false,
    lockoutUnknown: true,
    lockoutDetail: '',
    lockoutThreshold: -1,
    lockoutDuration: -1,
    lockoutWindow: -1,
    guestExists: false,
    guestEnabled: false,
    guestUnknown: true,
    guestDetail: '',
    autoLogonEnabled: false,
    autoLogonUnknown: true,
    autoLogonDetail: '',
    passwordMinLength: -1,
    passwordComplexity: false,
    passwordComplexityUnknown: true,
    passwordUnknown: true,
    passwordPolicyDetail: '',
    smb1Disabled: false,
    smb1Unknown: true,
    smb1Detail: '',
    winrmHardened: false,
    winrmUnknown: true,
    winrmDetail: '',
    anonymousOK: false,
    anonymousUnknown: true,
    anonymousDetail: '',
  })

  const form = reactive({
    accUser: '',
    accNewName: '',
    accPass1: '',
    accPass2: '',
    rdpPort: 3389,
    fwPort: 8080,
    timeZone: '',
    ntpServer: '',
    powerDelay: 60,
  })

  function applyStatus(st) {
    const prevRdpPort = state.rdpPort
    const prevTimeZone = state.timeZone
    const prevNtp = state.ntpServer

    state.overview = st.overview
    state.accounts = st.accounts || []
    state.rdpEnabled = !!st.rdpEnabled
    state.rdpPort = st.rdpPort || 0
    state.rdpAvailable = st.rdpAvailable !== false
    state.rdpNLA = !!st.rdpNLA
    state.rdpNLAUnknown = !!st.rdpNLAUnknown
    state.updateDisabled = !!st.updateDisabled
    state.updateHasBackup = !!st.updateHasBackup
    state.updateUnknown = !!st.updateUnknown
    state.updateDetail = st.updateDetail
    state.defenderDisabled = !!st.defenderDisabled
    state.defenderUnknown = !!st.defenderUnknown
    state.defenderDetail = st.defenderDetail || ''
    state.firewallSummary = st.firewallSummary
    state.firewallDomain = st.firewallDomain || ''
    state.firewallPrivate = st.firewallPrivate || ''
    state.firewallPublic = st.firewallPublic || ''
    state.firewallAllOn = !!st.firewallAllOn
    state.firewallAllOff = !!st.firewallAllOff
    state.pingBlocked = !!st.pingBlocked
    state.pingIPv4Blocked = !!st.pingIPv4Blocked
    state.pingIPv6Blocked = !!st.pingIPv6Blocked
    state.pingState = st.pingState || 'unknown'
    state.riskPortsBlocked = !!st.riskPortsBlocked
    state.riskPortsPartial = !!st.riskPortsPartial
    state.riskPortsUnknown = !!st.riskPortsUnknown
    state.riskPortsDetail = st.riskPortsDetail || ''
    state.riskPorts = st.riskPorts || []
    state.timeText = st.timeText
    state.timeZone = st.timeZone
    state.timeUnknown = !!st.timeUnknown
    state.ntpServer = st.ntpServer
    state.warnings = st.warnings || []
    state.lockoutDisabled = !!st.lockoutDisabled
    state.lockoutUnknown = !!st.lockoutUnknown
    state.lockoutDetail = st.lockoutDetail || ''
    state.lockoutThreshold = Number.isFinite(st.lockoutThreshold) ? st.lockoutThreshold : -1
    state.lockoutDuration = Number.isFinite(st.lockoutDuration) ? st.lockoutDuration : -1
    state.lockoutWindow = Number.isFinite(st.lockoutWindow) ? st.lockoutWindow : -1
    state.guestExists = !!st.guestExists
    state.guestEnabled = !!st.guestEnabled
    state.guestUnknown = !!st.guestUnknown
    state.guestDetail = st.guestDetail || ''
    state.autoLogonEnabled = !!st.autoLogonEnabled
    state.autoLogonUnknown = !!st.autoLogonUnknown
    state.autoLogonDetail = st.autoLogonDetail || ''
    state.passwordMinLength = Number.isFinite(st.passwordMinLength) ? st.passwordMinLength : -1
    state.passwordComplexity = !!st.passwordComplexity
    state.passwordComplexityUnknown = !!st.passwordComplexityUnknown
    state.passwordUnknown = !!st.passwordUnknown
    state.passwordPolicyDetail = st.passwordPolicyDetail || ''
    state.smb1Disabled = !!st.smb1Disabled
    state.smb1Unknown = !!st.smb1Unknown
    state.smb1Detail = st.smb1Detail || ''
    state.winrmHardened = !!st.winrmHardened
    state.winrmUnknown = !!st.winrmUnknown
    state.winrmDetail = st.winrmDetail || ''
    state.anonymousOK = !!st.anonymousOK
    state.anonymousUnknown = !!st.anonymousUnknown
    state.anonymousDetail = st.anonymousDetail || ''

    // Don't overwrite in-progress form edits (compare against previous status).
    // Empty form fields always accept the first server value.
    if (state.rdpAvailable && st.rdpPort && (!form.rdpPort || form.rdpPort === prevRdpPort)) {
      form.rdpPort = st.rdpPort
    }
    if (st.timeZone && st.timeZone !== '-' && (!form.timeZone || form.timeZone === prevTimeZone)) {
      form.timeZone = st.timeZone
    }
    if (st.ntpServer && st.ntpServer !== '-' && (!form.ntpServer || form.ntpServer === prevNtp)) {
      form.ntpServer = st.ntpServer
    }

    if (!state.accounts.length) form.accUser = ''
    else {
      const stillThere = state.accounts.some((a) => a.name === form.accUser)
      if (!form.accUser || !stillThere) {
        const cur = state.accounts.find((a) => a.current)
        form.accUser = cur?.name || state.accounts[0].name
      }
    }

    const prev = lastWarnings
    lastWarnings = state.warnings.slice()
    for (const w of state.warnings) {
      if (!prev.includes(w)) appendLog(t('提示: ') + t(w))
    }
  }

  function applyOverviewDetail(d) {
    if (!state.overview) return
    state.overview = {
      ...state.overview,
      memoryModules: d.memoryModules || state.overview.memoryModules,
      physicalDisks: Array.isArray(d.physicalDisks)
        ? d.physicalDisks
        : state.overview.physicalDisks,
      gpus: Array.isArray(d.gpus) ? d.gpus : state.overview.gpus,
      activated: d.activated,
      activationStatus: d.activationStatus || state.overview.activationStatus,
    }
  }

  function markOverviewDetailFailed(msg) {
    if (!state.overview) return
    const fail = detailFail
    state.overview = {
      ...state.overview,
      memoryModules:
        state.overview.memoryModules === '检测中…' ? fail : state.overview.memoryModules,
      physicalDisks: state.overview.physicalDisks?.length ? state.overview.physicalDisks : [fail],
      gpus: state.overview.gpus?.length ? state.overview.gpus : [fail],
      activationStatus:
        state.overview.activationStatus === '检测中…' ? fail : state.overview.activationStatus,
    }
    appendLog(t('概览详情: ') + msg)
  }

  async function queueOverviewDetail() {
    const seq = ++detailSeq
    overviewDetailLoading.value = true
    try {
      const d = await api.getOverviewDetail()
      if (seq !== detailSeq) return
      applyOverviewDetail(d)
    } catch (e) {
      if (seq !== detailSeq) return
      markOverviewDetailFailed(e?.message || String(e))
    } finally {
      if (seq === detailSeq) overviewDetailLoading.value = false
    }
  }

  async function refresh(showLog = false, invalidate = false, queueDetail = false, module = '') {
    const seq = ++statusSeq
    const requested = module ? [module] : statusModules
    for (const key of requested) {
      latestStatus.set(key, seq)
      phases[key] = 'loading'
    }
    pendingStatus++
    loading.value = true
    try {
      const snapshot = module
        ? await api.getModuleStatus(module, invalidate)
        : await api.getStatus(invalidate)
      if (!snapshot) throw Error(t('状态读取失败，请刷新重试'))
      const current = requested.filter((key) => latestStatus.get(key) === seq)
      if (!current.length) return snapshot
      let st = snapshot
      if (module || current.length !== statusModules.length) {
        st = state
        for (const key of current) st = mergeModuleStatus(st, snapshot, key)
      }
      applyStatus(st)
      const collectedAt = new Date().toLocaleTimeString(locale.value, { hour12: false })
      for (const key of current) {
        updatedAt[key] = collectedAt
        phases[key] = 'ready'
      }
      if (!module && current.length === statusModules.length) updatedAt.all = collectedAt
      if (showLog) appendLog(t('已刷新'))
      if (queueDetail && current.includes('overview')) queueOverviewDetail()
      return snapshot
    } catch (e) {
      for (const key of requested) if (latestStatus.get(key) === seq) phases[key] = 'failed'
      const msg = t(e?.message || String(e))
      appendLog(t('刷新失败: ') + msg)
      if (showLog) ElMessage.error(t('刷新失败: ') + msg)
      throw e
    } finally {
      pendingStatus--
      loading.value = pendingStatus > 0
    }
  }

  async function ensureFirewallRules() {
    const seq = ++rulesSeq
    try {
      const list = (await api.getFirewallRules()) || []
      if (seq !== rulesSeq) return
      firewallRules.value = list
      return list
    } catch (e) {
      if (seq !== rulesSeq) return
      firewallRules.value = []
      ElMessage.warning(t('防火墙规则加载失败: ') + (e?.message || e))
    }
  }

  async function ensureRdpHistory() {
    const seq = ++historySeq
    rdpHistoryLoading.value = true
    try {
      const list = (await api.getRdpHistory()) || []
      if (seq !== historySeq) return
      rdpHistory.value = list
    } catch (e) {
      if (seq !== historySeq) return
      ElMessage.warning(t('RDP 连接记录加载失败: ') + (e?.message || e))
      rdpHistory.value = []
    } finally {
      if (seq === historySeq) rdpHistoryLoading.value = false
    }
  }

  async function ensureTimeZones() {
    try {
      const zones = await api.getTimeZones()
      timeZones.value = zones?.length ? zones : []
    } catch (e) {
      timeZones.value = []
      ElMessage.warning(e?.message || t('时区列表加载失败'))
    }
  }

  return {
    loading,
    updatedAt,
    phases,
    overviewDetailLoading,
    state,
    form,
    firewallRules,
    timeZones,
    refresh,
    ensureFirewallRules,
    ensureRdpHistory,
    rdpHistory,
    rdpHistoryLoading,
    ensureTimeZones,
  }
}
