<script setup>
import { t, locale, setLocale } from './i18n/index.js'
import { LANGUAGE_OPTIONS } from './i18n/locale.js'

import {
  computed,
  defineAsyncComponent,
  nextTick,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  watch,
} from 'vue'
import zhCn from 'element-plus/dist/locale/zh-cn.mjs'
import zhTw from 'element-plus/dist/locale/zh-tw.mjs'
import en from 'element-plus/dist/locale/en.mjs'
import {
  Monitor,
  User,
  Connection,
  Lock,
  Clock,
  SwitchButton,
  Refresh,
  FirstAidKit,
  Download,
  Key,
} from '@element-plus/icons-vue'
import { APP_VERSION as APP_VERSION_FALLBACK, MENUS } from './constants.js'
import { api } from './api/index.js'
import { useAppState } from './composables/useAppState.js'
import { useSystemActions } from './composables/useSystemActions.js'
import { appendBoundedLog } from './composables/logBuffer.js'
import HelpDialog from './components/HelpDialog.vue'
import OpLog from './components/OpLog.vue'
import OperationStatus from './components/OperationStatus.vue'
import RdpSafetyBanner from './components/RdpSafetyBanner.vue'

const OverviewView = defineAsyncComponent(() => import('./views/OverviewView.vue'))
const AccountView = defineAsyncComponent(() => import('./views/AccountView.vue'))
const RdpView = defineAsyncComponent(() => import('./views/RdpView.vue'))
const FirewallView = defineAsyncComponent(() => import('./views/FirewallView.vue'))
const HardenView = defineAsyncComponent(() => import('./views/HardenView.vue'))
const DefenderView = defineAsyncComponent(() => import('./views/DefenderView.vue'))
const TimeView = defineAsyncComponent(() => import('./views/TimeView.vue'))
const PowerView = defineAsyncComponent(() => import('./views/PowerView.vue'))
const UpdateView = defineAsyncComponent(() => import('./views/UpdateView.vue'))
const SelfUpdateView = defineAsyncComponent(() => import('./views/SelfUpdateView.vue'))
const SystemLogsView = defineAsyncComponent(() => import('./views/SystemLogsView.vue'))
const NetworkView = defineAsyncComponent(() => import('./views/NetworkView.vue'))
const systemLogsView = ref(null)
const overviewView = ref(null)
const networkSummary = ref(null)

const ICONS = {
  Monitor,
  User,
  Connection,
  Lock,
  Clock,
  SwitchButton,
  Refresh,
  FirstAidKit,
  Download,
  Key,
}

const active = ref('overview')
const helpOpen = ref(false)
const elementLocale = computed(() => ({ en, 'zh-Hans': zhCn, 'zh-Hant': zhTw })[locale.value])
const busy = ref(false)
const operation = reactive({ phase: 'idle', title: '', detail: '', elapsed: 0, module: '' })
const logs = ref([])
const opLog = ref(null)
const appUpdate = reactive({
  checkFailed: false,
  currentVersion: '',
  latestVersion: '',
  hasUpdate: false,
  assetName: '',
  assetURL: '',
  assetSize: 0,
  assetSHA256: '',
  notes: '',
  downloaded: false,
  downloadPath: '',
  verified: false,
  error: '',
  downloading: false,
  downloadedBytes: 0,
  bytesPerSecond: 0,
})
const appUpdateChecking = ref(false)
const autoDownload = ref(true)
try {
  autoDownload.value = localStorage.getItem('wintoolbox.autoDownload') !== 'false'
} catch {
  /* Use the in-memory default. */
}
watch(autoDownload, (value) => {
  try {
    localStorage.setItem('wintoolbox.autoDownload', String(value))
  } catch {
    /* Session only. */
  }
})

function appendLog(msg, module = active.value) {
  const time = new Date().toLocaleTimeString(locale.value, { hour12: false })
  const title = MENUS.find((menu) => menu.key === module)?.title || module
  appendBoundedLog(logs.value, `[${time}] [${title}] ${t(msg)}`)
}

let updateInfoRevision = 0
function applyAppUpdateInfo(info) {
  if (!info) return
  updateInfoRevision++
  appUpdate.currentVersion = String(info.currentVersion || '').replace(/^v/i, '')
  appUpdate.latestVersion = String(info.latestVersion || '').replace(/^v/i, '')
  appUpdate.hasUpdate = !!info.hasUpdate
  appUpdate.assetName = info.assetName || ''
  appUpdate.assetURL = info.assetURL || ''
  appUpdate.assetSize = info.assetSize || 0
  appUpdate.assetSHA256 = info.assetSHA256 || ''
  appUpdate.notes = info.notes || ''
  appUpdate.downloaded = !!info.downloaded
  appUpdate.downloadPath = info.downloadPath || ''
  appUpdate.verified = !!info.verified
  appUpdate.error = info.error || ''
  appUpdate.downloading = !!info.downloading
  appUpdate.downloadedBytes = info.downloadedBytes || 0
  appUpdate.bytesPerSecond = info.bytesPerSecond || 0
}

const {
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
  ensureTimeZones,
  ensureRdpHistory,
  rdpHistory,
  rdpHistoryLoading,
} = useAppState({ appendLog })

const activePhase = computed(() => phases[active.value])
const controlsBusy = computed(
  () => busy.value || (activePhase.value !== undefined && activePhase.value !== 'ready'),
)
function stamp(key) {
  updatedAt[key] = new Date().toLocaleTimeString(locale.value, { hour12: false })
}
const actions = useSystemActions({
  busy,
  operation,
  appendLog,
  refresh: (showLog, module) => refreshActive(showLog, false, false, module),
  getModule: () => active.value,
  form,
  state,
  ensureRdpHistory,
})

const status = computed(() => ({
  rdpEnabled: state.rdpEnabled,
  rdpPort: state.rdpPort,
  rdpAvailable: state.rdpAvailable,
  rdpNLA: state.rdpNLA,
  rdpNLAUnknown: state.rdpNLAUnknown,
  updateDisabled: state.updateDisabled,
  updateHasBackup: state.updateHasBackup,
  updateUnknown: state.updateUnknown,
  updateDetail: state.updateDetail,
  defenderDisabled: state.defenderDisabled,
  defenderUnknown: state.defenderUnknown,
  defenderDetail: state.defenderDetail,
  firewallSummary: state.firewallSummary,
  firewallDomain: state.firewallDomain,
  firewallPrivate: state.firewallPrivate,
  firewallPublic: state.firewallPublic,
  firewallAllOn: state.firewallAllOn,
  firewallAllOff: state.firewallAllOff,
  pingBlocked: state.pingBlocked,
  pingIPv4Blocked: state.pingIPv4Blocked,
  pingIPv6Blocked: state.pingIPv6Blocked,
  pingState: state.pingState,
  riskPortsBlocked: state.riskPortsBlocked,
  riskPortsPartial: state.riskPortsPartial,
  riskPortsUnknown: state.riskPortsUnknown,
  riskPortsDetail: state.riskPortsDetail,
  riskPorts: state.riskPorts,
  timeText: state.timeText,
  timeUnknown: state.timeUnknown,
  smb1Disabled: state.smb1Disabled,
  smb1Unknown: state.smb1Unknown,
  smb1Detail: state.smb1Detail,
  winrmHardened: state.winrmHardened,
  winrmUnknown: state.winrmUnknown,
  winrmDetail: state.winrmDetail,
  anonymousOK: state.anonymousOK,
  anonymousUnknown: state.anonymousUnknown,
  anonymousDetail: state.anonymousDetail,
}))

const activeMenu = computed(() => MENUS.find((m) => m.key === active.value))

watch(active, (key) => {
  nextTick(() => document.querySelector('.app-main')?.scrollTo({ top: 0 }))
  if (key === 'firewall') ensureFirewallRules()
  if (key === 'time') ensureTimeZones()
  if (key === 'selfupdate' && !appUpdate.latestVersion && !appUpdateChecking.value) {
    onCheckAppUpdate(false)
  }
})

const APP_VERSION = ref(APP_VERSION_FALLBACK)

async function onCheckAppUpdate(showToast = true) {
  if (appUpdateChecking.value || busy.value) return
  appUpdateChecking.value = true
  let checked = false
  try {
    const info = await api.checkAppUpdate()
    if (!info?.latestVersion || info.error)
      throw Error(info?.error || t('状态读取失败，请刷新重试'))
    checked = true
    stamp('selfupdate')
    appUpdate.checkFailed = false
    applyAppUpdateInfo(info)
    if (info?.hasUpdate) {
      appendLog(t('发现新版本 v{0}', [info.latestVersion]))
      if (autoDownload.value && (!info.downloaded || !info.verified)) {
        const dl = await api.downloadAppUpdate()
        applyAppUpdateInfo(dl)
        appendLog(t('已自动下载并校验 v{0}', [dl.latestVersion]))
        if (showToast) ElMessage.success(t('已下载并校验 v{0}，可安装并重启', [dl.latestVersion]))
      } else if (showToast && info.downloaded && info.verified) {
        ElMessage.success(t('已有校验通过的 v{0}，可安装并重启', [info.latestVersion]))
      }
    } else if (showToast) {
      ElMessage.success(t('已是最新版本'))
      appendLog(t('软件已是最新版本'))
    }
  } catch (e) {
    const msg = t(e?.message || String(e))
    appUpdate.checkFailed = !checked
    if (!checked) {
      applyAppUpdateInfo({ currentVersion: APP_VERSION.value })
      delete updatedAt.selfupdate
    } else {
      updateInfoRevision++
      appUpdate.downloading = false
    }
    appUpdate.error = t(checked ? '下载更新失败: ' : '检查更新失败: ') + msg
    appendLog(appUpdate.error, 'selfupdate')
    if (showToast) ElMessage.error(appUpdate.error)
  } finally {
    appUpdateChecking.value = false
  }
}

async function onDownloadAppUpdate() {
  if (busy.value || appUpdateChecking.value || appUpdate.checkFailed) return
  busy.value = true
  try {
    const info = await api.downloadAppUpdate()
    applyAppUpdateInfo(info)
    appendLog(t('已下载并校验 v{0}', [info.latestVersion]))
    ElMessage.success(info.verified ? t('更新包已下载并完成 SHA256 校验') : t('更新包已下载'))
  } catch (e) {
    const msg = t(e?.message || String(e))
    updateInfoRevision++
    appUpdate.downloading = false
    appUpdate.error = t('下载更新失败: ') + msg
    appendLog(appUpdate.error, 'selfupdate')
    ElMessage.error(t('下载更新失败: ') + msg)
  } finally {
    busy.value = false
  }
}

async function onApplyAppUpdate() {
  if (busy.value || appUpdateChecking.value || appUpdate.checkFailed) return
  busy.value = true
  try {
    await ElMessageBox.confirm(
      t('确认安装 v{0} 并重启 WinToolBox？', [appUpdate.latestVersion || '']),
      t('安装更新'),
      { type: 'warning', confirmButtonText: t('安装并重启'), cancelButtonText: t('取消') },
    )
  } catch {
    busy.value = false
    return
  }
  try {
    await api.applyAppUpdate()
    appendLog(t('正在安装更新并重启…'))
    ElMessage.success(t('正在安装更新，程序即将重启'))
  } catch (e) {
    const msg = t(e?.message || String(e))
    appendLog(t('安装更新失败: ') + msg)
    ElMessage.error(t('安装更新失败: ') + msg)
    busy.value = false
  }
}

onMounted(async () => {
  appendLog(t('就绪'))
  try {
    const key = 'wintoolbox.helpSeen'
    if (localStorage.getItem(key) !== '1') {
      helpOpen.value = true
      localStorage.setItem(key, '1')
    }
  } catch {
    // Help remains available from the toolbar when storage is unavailable.
  }
  try {
    const info = await api.getAppInfo()
    if (info?.version) APP_VERSION.value = info.version
  } catch {
    /* keep fallback from constants.js */
  }
  try {
    await refresh(false, false, true)
  } catch {
    /* refresh already reported */
  }
  ensureTimeZones()
  if (!updatedAt.selfupdate) onCheckAppUpdate(false)
})

async function onRefresh() {
  const key = active.value
  if (key === 'systemlogs') {
    await systemLogsView.value?.refresh()
    return
  }
  try {
    const queueDetail = active.value === 'overview'
    const healthRefresh = queueDetail ? overviewView.value?.refreshHealth() : undefined
    await Promise.all([refreshActive(true, true, queueDetail), healthRefresh])
    if (key === 'time') await ensureTimeZones()
    if (key === 'selfupdate') await onCheckAppUpdate(false)
  } catch {
    /* refresh already reported */
  }
}
let updatePoll
let pollPending = false
onMounted(() => {
  updatePoll = setInterval(async () => {
    if (pollPending || (!appUpdateChecking.value && !appUpdate.downloading && !busy.value)) return
    pollPending = true
    const revision = updateInfoRevision
    try {
      const info = await api.getAppUpdateInfo()
      if (info?.currentVersion && revision === updateInfoRevision && !appUpdate.checkFailed)
        applyAppUpdateInfo(info)
    } catch {
      /* next poll retries */
    } finally {
      pollPending = false
    }
  }, 750)
})
onUnmounted(() => clearInterval(updatePoll))
async function refreshActive(
  showLog = false,
  invalidate = false,
  queueDetail = false,
  module = '',
) {
  const key = module || active.value
  if (['power', 'selfupdate', 'systemlogs'].includes(key)) return
  const snapshot = await refresh(showLog, invalidate, queueDetail || key === 'overview', key)
  if (key === 'firewall') return { ...snapshot, rules: await ensureFirewallRules() }
  return snapshot
}
async function cancelUpdateDownload() {
  await api.cancelAppUpdateDownload()
}
</script>

<template>
  <el-config-provider :locale="elementLocale">
    <el-container class="app-shell">
      <el-aside width="232px" class="app-aside">
        <div class="brand">
          <img class="brand__logo" src="/logo.svg" width="40" height="40" alt="WinToolBox" />
          <div class="brand__text">
            <div class="brand__title">WinToolBox</div>
            <div class="brand__sub">{{ t('本地运维工具箱') }}</div>
          </div>
        </div>

        <el-select
          :model-value="locale"
          aria-label="Language / 语言 / 語言"
          class="language-picker"
          @update:model-value="setLocale"
        >
          <el-option
            v-for="language in LANGUAGE_OPTIONS"
            :key="language.value"
            :label="language.label"
            :value="language.value"
          />
        </el-select>

        <el-menu
          :default-active="active"
          class="side-menu"
          background-color="transparent"
          text-color="#c5d0dc"
          active-text-color="#ffffff"
          @select="(k) => (active = k)"
        >
          <el-menu-item v-for="m in MENUS" :key="m.key" :index="m.key" :data-menu="m.key">
            <el-icon>
              <component :is="ICONS[m.icon]" />
            </el-icon>
            <span>{{ m.title }}</span>
          </el-menu-item>
        </el-menu>

        <div class="aside-foot">
          <span>© WinToolBox</span><span class="brand__ver">{{ APP_VERSION }}</span>
        </div>
      </el-aside>

      <el-container class="app-main-wrap">
        <el-header class="app-header" height="60px">
          <div class="header-left">
            <div class="header-title">{{ activeMenu?.title }}</div>
            <div class="header-desc">
              {{ activeMenu?.desc
              }}<span v-if="updatedAt[active]">{{ t('· 状态采集') }} {{ updatedAt[active] }}</span>
            </div>
          </div>
          <div class="header-actions">
            <el-button round @click="helpOpen = true">{{ t('帮助') }}</el-button>
            <el-button
              v-if="!['network', 'power'].includes(active)"
              type="primary"
              round
              :loading="activePhase === 'loading' || (active === 'selfupdate' && appUpdateChecking)"
              :disabled="busy"
              @click="onRefresh"
              >{{ t('刷新') }}</el-button
            >
          </div>
        </el-header>

        <OperationStatus
          :operation="operation"
          @dismiss="operation.phase = 'idle'"
          @show-log="opLog?.expand()"
        />
        <RdpSafetyBanner />
        <HelpDialog v-model="helpOpen" @navigate="active = $event" />
        <el-main class="app-main" :aria-busy="loading || busy">
          <div
            v-if="activePhase === 'failed' && updatedAt[active]"
            class="status-notice"
            role="alert"
          >
            {{ t('刷新失败，当前为上次结果，请重试') }}
          </div>
          <KeepAlive :max="MENUS.length">
            <div v-if="activePhase && !updatedAt[active]" :data-view="active">
              <div v-if="activePhase === 'failed'" class="status-notice" role="alert">
                {{ t('状态读取失败，请刷新重试') }}
              </div>
              <el-skeleton v-else animated :rows="4" />
            </div>
            <SystemLogsView
              v-else-if="active === 'systemlogs'"
              ref="systemLogsView"
              @loaded="stamp('systemlogs')"
              @cleared="delete updatedAt.systemlogs"
            />
            <NetworkView v-else-if="active === 'network'" @checked="networkSummary = $event" />
            <OverviewView
              v-else-if="active === 'overview'"
              ref="overviewView"
              :overview="state.overview"
              :network-summary="networkSummary"
              @open-logs="active = 'systemlogs'"
              :detail-loading="overviewDetailLoading"
            />
            <AccountView
              v-else-if="active === 'account'"
              :accounts="state.accounts"
              :form="form"
              :busy="controlsBusy"
              :lockout-disabled="state.lockoutDisabled"
              :lockout-unknown="state.lockoutUnknown"
              :lockout-detail="state.lockoutDetail"
              :lockout-threshold="state.lockoutThreshold"
              :lockout-duration="state.lockoutDuration"
              :lockout-window="state.lockoutWindow"
              :guest-exists="state.guestExists"
              :guest-enabled="state.guestEnabled"
              :guest-unknown="state.guestUnknown"
              :guest-detail="state.guestDetail"
              :auto-logon-enabled="state.autoLogonEnabled"
              :auto-logon-unknown="state.autoLogonUnknown"
              :auto-logon-detail="state.autoLogonDetail"
              :password-min-length="state.passwordMinLength"
              :password-complexity="state.passwordComplexity"
              :password-complexity-unknown="state.passwordComplexityUnknown"
              :password-unknown="state.passwordUnknown"
              :password-policy-detail="state.passwordPolicyDetail"
              @rename-account="actions.onAccRename"
              @change-pass="actions.onAccPass"
              @set-enabled="actions.onAccEnabled"
              @set-admin="actions.onAccAdmin"
              @disable-lockout="actions.onDisableLockout"
              @enable-lockout="actions.onEnableLockout"
              @set-lockout-policy="actions.onSetLockoutPolicy"
              @disable-guest="actions.onDisableGuest"
              @disable-autologon="actions.onDisableAutoLogon"
              @enable-password-policy="actions.onEnablePasswordPolicy"
            />
            <RdpView
              v-else-if="active === 'rdp'"
              :status="status"
              :form="form"
              :busy="controlsBusy"
              :history="rdpHistory"
              :history-loading="rdpHistoryLoading"
              @clear-history="actions.onRdpClearHistory"
              @clear-history-kind="actions.onRdpClearHistoryByKind"
              @delete-history="actions.onRdpDeleteHistory"
              @refresh-history="ensureRdpHistory"
              @save-port="actions.onRdpPort"
              @toggle="actions.onRdpToggle"
              @set-nla="actions.onRdpNLA"
            />
            <FirewallView
              v-else-if="active === 'firewall'"
              :status="status"
              :rules="firewallRules"
              :form="form"
              :busy="controlsBusy"
              @allow="actions.onFwAllow"
              @remove="actions.onFwRemove"
              @remove-row="actions.onFwRemovePort"
              @enable-all="actions.onFwEnableAll"
              @disable-all="actions.onFwDisableAll"
              @disable-ping="actions.onFwDisablePing"
              @enable-ping="actions.onFwEnablePing"
              @clear-allow-all="actions.onFwClearAllAllowRules"
              @block-risk="actions.onFwBlockRisk"
              @unblock-risk="actions.onFwUnblockRisk"
            />
            <HardenView
              v-else-if="active === 'harden'"
              :status="status"
              :busy="controlsBusy"
              @disable-smb1="actions.onDisableSMBv1"
              @harden-winrm="actions.onHardenWinRM"
              @restrict-anonymous="actions.onRestrictAnonymous"
            />
            <DefenderView
              v-else-if="active === 'defender'"
              :status="status"
              :busy="controlsBusy"
              @disable="actions.onDisableDefender"
              @enable="actions.onEnableDefender"
            />
            <TimeView
              v-else-if="active === 'time'"
              :status="status"
              :zones="timeZones"
              :form="form"
              :busy="controlsBusy"
              @apply-tz="actions.onApplyTZ"
              @save-ntp="actions.onSaveNTP"
              @sync="actions.onSyncNTP"
              @test-ntp="actions.onTestNTP"
            />
            <PowerView
              v-else-if="active === 'power'"
              :form="form"
              :busy="controlsBusy"
              @lock="actions.onLock"
              @restart="actions.onRestart"
              @shutdown="actions.onShutdown"
              @abort="actions.onAbortPower"
            />
            <UpdateView
              v-else-if="active === 'update'"
              :status="status"
              :busy="controlsBusy"
              @disable="actions.onDisableUpdate"
              @enable="actions.onEnableUpdate"
            />
            <SelfUpdateView
              v-else-if="active === 'selfupdate'"
              :info="appUpdate"
              :busy="controlsBusy"
              :checking="appUpdateChecking"
              :auto-download="autoDownload"
              @update:auto-download="(value) => (autoDownload = value)"
              @check="() => onCheckAppUpdate(true)"
              @download="onDownloadAppUpdate"
              @apply="onApplyAppUpdate"
              @cancel="cancelUpdateDownload"
            />
          </KeepAlive>
        </el-main>

        <OpLog ref="opLog" :lines="logs" @clear="logs = []" />
      </el-container>
    </el-container>
  </el-config-provider>
</template>

<style scoped>
.app-shell {
  height: 100vh;
  overflow: hidden;
}

.app-aside {
  background:
    radial-gradient(120% 80% at 0% 0%, rgba(59, 130, 246, 0.16), transparent 55%),
    linear-gradient(180deg, var(--wt-sidebar-bg-2), var(--wt-sidebar-bg));
  display: flex;
  flex-direction: column;
  border-right: 1px solid rgba(255, 255, 255, 0.06);
}

.brand {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 18px 8px;
}

.brand__logo {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  flex-shrink: 0;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.28);
}

.brand__title {
  font-size: 17px;
  font-weight: 700;
  color: #fff;
  letter-spacing: 0.2px;
  line-height: 1.2;
}

.brand__text {
  min-width: 0;
}

.brand__sub {
  margin-top: 3px;
  font-size: 12px;
  color: var(--wt-sidebar-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.language-picker {
  margin: 6px 12px 10px;
  width: calc(100% - 24px);
}
.status-notice {
  padding: 12px 16px;
  background: #fff7ed;
  color: #92400e;
  border: 1px solid #fed7aa;
  border-radius: 8px;
  margin-bottom: 12px;
}

.brand__ver {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  color: #dbeafe;
  background: rgba(59, 130, 246, 0.18);
  border: 1px solid rgba(147, 197, 253, 0.22);
}

.side-menu {
  scrollbar-width: thin;
  scrollbar-color: #7892ae transparent;
  --el-menu-item-height: clamp(30px, calc((100vh - 200px) / 12), 42px);
  --el-menu-base-level-padding: 14px;
  border-right: none;
  flex: 1;
  padding: 4px 12px 12px;
}

.side-menu :deep(.el-menu-item) {
  border-radius: 10px;
  margin-bottom: 2px;
  transition:
    background 0.18s ease,
    color 0.18s ease;
}

.side-menu :deep(.el-menu-item.is-active) {
  background: var(--wt-sidebar-active-soft) !important;
  color: #fff !important;
  box-shadow: inset 3px 0 0 var(--wt-sidebar-active);
}

.side-menu :deep(.el-menu-item:hover) {
  background: rgba(255, 255, 255, 0.07);
}

.aside-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 18px;
  font-size: 11px;
  color: var(--wt-sidebar-muted);
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  line-height: 1.5;
}

.app-main-wrap {
  background: linear-gradient(180deg, #f7f9fc 0%, var(--wt-page-bg) 120px);
  min-width: 0;
  min-height: 0;
}

.app-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 22px;
  background: rgba(255, 255, 255, 0.86);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--wt-border);
}

.header-actions {
  display: flex;
  flex-shrink: 0;
  margin-left: 12px;
}

.header-left {
  min-width: 0;
}

.header-title {
  font-size: 17px;
  font-weight: 650;
  color: var(--wt-text-primary);
  letter-spacing: -0.01em;
}

.header-desc {
  margin-top: 2px;
  font-size: 12px;
  color: var(--wt-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-main {
  padding: 18px 22px 14px;
  overflow: auto;
  min-height: 0;
}
@media (max-height: 620px) {
  .brand {
    padding: 6px 16px 4px;
  }
  .brand__logo {
    width: 30px;
    height: 30px;
  }
  .brand__sub {
    display: none;
  }
  .language-picker {
    margin: 2px 12px 4px;
  }
  .aside-foot {
    padding: 3px 16px;
  }
  .side-menu {
    padding: 2px 10px;
    --el-menu-item-height: clamp(28px, calc((100vh - 120px) / 12), 40px);
  }
  .side-menu :deep(.el-menu-item) {
    font-size: 13px;
    margin-bottom: 0;
  }
  .app-header {
    height: 52px;
    padding: 0 16px;
  }
  .app-main {
    padding: 12px 16px;
  }
}
</style>
