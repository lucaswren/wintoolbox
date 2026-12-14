// Mock-only UI checks. No call reaches a Windows administrative operation.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const root = path.resolve(__dirname, '..')
const mock = fs.readFileSync(path.join(root, 'docs/capture_screens.py'), 'utf8').match(/MOCK_JS = r"""([\s\S]*?)"""/)[1]
const cases = [
  { language: 'en', policy: 'Security policies' },
  { language: 'zh-Hant', policy: '安全策略' },
  { language: 'zh-Hans', policy: '安全策略' },
]
const keys = ['overview','network','systemlogs','account','rdp','firewall','defender','harden','time','power','update','selfupdate']
async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE })
  const out = path.join(root, 'artifacts/ui/i18n')
  fs.mkdirSync(out, {recursive:true})
  try {
    for (const tc of cases) {
      const context = await browser.newContext({ viewport: {width:960,height:600}, locale:'en-US' })
      await context.addInitScript(mock + `\nwindow.go.ui.App.GetAppInfo = async () => ({ name: 'WinToolBox', version: 'v1.0.0', language: ${JSON.stringify(tc.language)} });`)
      const page = await context.newPage()
      await page.setViewportSize({width:1280,height:800});
      const errors = []
      page.on('pageerror', error => errors.push(String(error)))
      const dist = path.resolve(root, 'frontend/dist')
      await page.route('**/*', route => {
        const url = new URL(route.request().url())
        const file = path.resolve(dist, url.pathname.slice(1) || 'index.html')
        if(url.hostname !== 'wintoolbox.test' || !file.startsWith(dist + path.sep) || !fs.existsSync(file)) return route.abort()
        return route.fulfill({path:file})
      })
      await page.goto('http://wintoolbox.test/', {waitUntil:'networkidle'})
      assert.equal(await page.locator('html').getAttribute('lang'), tc.language)
      await page.locator('.app-aside .el-select__wrapper').click()
      assert.deepEqual(await page.getByRole('option').allTextContents(),['English','繁體中文','简体中文'])
      await page.keyboard.press('Escape')
      for(const selector of ['.app-main','.side-menu']) {
        const size=await page.locator(selector).evaluate(el=>({height:el.clientHeight,scroll:el.scrollHeight,width:el.clientWidth,scrollWidth:el.scrollWidth}));
        assert.ok((selector === '.app-main' || size.scroll<=size.height+2) && size.scrollWidth<=size.width+2, tc.language+selector+JSON.stringify(size));
      }
      await page.screenshot({path:path.join(out,tc.language+'-overview-1280.png')});
      await page.setViewportSize({width:960,height:600});
      for (let i = 0; i < keys.length; i++) {
        const menu = page.locator(`[data-menu="${keys[i]}"]`)
        await menu.scrollIntoViewIfNeeded()
        await menu.click()
        await page.locator(`[data-view="${keys[i]}"]`).waitFor()
        assert.ok(await page.locator('.app-main').evaluate(el => el.scrollWidth <= el.clientWidth + 2), tc.language + ':' + keys[i])
      }
      const catalog=JSON.parse(fs.readFileSync(path.join(root,'frontend/src/i18n/'+tc.language+'.json'),'utf8'))
      await page.locator('[data-menu="firewall"]').click()
      await page.evaluate(() => {
        const api=window.go.ui.App
        const original=api.GetModuleStatus
        window.riskWriteFinished=false
        api.BlockRiskPorts=()=>new Promise(resolve=>{window.finishRisk=()=>{window.riskWriteFinished=true;resolve()}})
        api.GetModuleStatus=async (...args)=>{
          const snapshot=await original(...args)
          if(args[0]==='firewall' && window.riskWriteFinished) return new Promise(resolve=>{
            window.finishRiskCheck=()=>{window.riskWriteFinished=false;resolve({...snapshot,riskPortsBlocked:true,riskPortsPartial:false,riskPortsUnknown:false,riskPorts:[135,139,445,5985,5986].map(port=>({port,blocked:true,name:'mock'}))})}
          })
          return snapshot
        }
      })
      await page.getByRole('button',{name:catalog['拦高危入站端口'],exact:true}).click()
      await page.locator('.el-message-box').getByRole('button',{name:catalog['确定'],exact:true}).click()
      await page.locator('.operation-status.running').waitFor()
      assert.equal(await page.getByRole('button',{name:catalog['拦高危入站端口'],exact:true}).isDisabled(),true)
      await page.locator('.el-message-box').waitFor({state:'hidden'})
      await page.screenshot({path:path.join(out,tc.language+'-risk-running.png')})
      await page.evaluate(()=>window.finishRisk())
      await page.locator('.operation-status.verifying').waitFor()
      await page.evaluate(()=>window.finishRiskCheck())
      await page.locator('.operation-status.completed').waitFor()
      assert.equal(await page.locator('[data-view="firewall"] .el-tag').filter({hasText:'TCP 445'}).count(),1)
      await page.screenshot({path:path.join(out,tc.language+'-risk-completed.png')})
      await page.evaluate(()=>{window.go.ui.App.UnblockRiskPorts=async()=>{throw Error('simulated failure: port 445')}})
      await page.getByRole('button',{name:catalog['移除高危拦截'],exact:true}).click()
      await page.locator('.el-message-box').getByRole('button',{name:catalog['确定'],exact:true}).click()
      await page.locator('.operation-status.failed').waitFor()
      await page.locator('.operation-status').getByRole('button',{name:catalog['查看日志'],exact:true}).click()
      assert.ok((await page.locator('.op-log__body').innerText()).includes('simulated failure: port 445'))
      await page.locator('.op-log__head button').first().click()
      await page.locator('.operation-status').getByRole('button',{name:catalog['关闭提示'],exact:true}).click()
      await page.evaluate(()=>{
        const api=window.go.ui.App
        const previous=api.GetModuleStatus
        api.BlockRiskPorts=async()=>{}
        api.GetModuleStatus=async(...args)=>({...await previous(...args),riskPortsUnknown:true})
      })
      await page.getByRole('button',{name:catalog['拦高危入站端口'],exact:true}).click()
      await page.locator('.el-message-box').getByRole('button',{name:catalog['确定'],exact:true}).click()
      await page.locator('.operation-status.warning').waitFor()
      await page.locator('.operation-status').getByRole('button',{name:catalog['关闭提示'],exact:true}).click()
      await page.getByRole('menuitem', {name:catalog['账户管理'],exact:true}).click()
      await page.getByRole('tab', {name:tc.policy,exact:true}).click()
      const field = page.locator('.el-tab-pane:visible .el-input-number input').first()
      await field.fill('15')
      await field.press('Tab')
      await page.screenshot({path:path.join(out,tc.language+'-account-960.png')})
      // Switch with the public selector; cached views and library dialogs must follow.
      if (tc.language === 'en') {
        await page.locator('.app-aside .el-select__wrapper').click()
        await page.getByRole('option', {name:'简体中文',exact:true}).click()
      }
      await page.locator('.app-aside .el-select__wrapper').click()
      await page.getByRole('option', {name:'English',exact:true}).click()
      assert.equal(await page.locator('html').getAttribute('lang'), 'en')
      assert.equal(await field.inputValue(), '15')
      await page.getByRole('button', {name:'Disable Guest account',exact:true}).click()
      await page.getByRole('button', {name:'Cancel',exact:true}).click()
      await page.reload({waitUntil:'networkidle'})
      assert.equal(await page.locator('html').getAttribute('lang'), 'en')
      assert.equal(await page.evaluate(() => localStorage.getItem('wintoolbox.language')), 'en')
      await page.setViewportSize({width:1120,height:720})
      await page.getByRole('menuitem', {name:'Firewall',exact:true}).click()
      await page.locator('[data-view="firewall"]').waitFor()
      await page.screenshot({path:path.join(out,tc.language+'-firewall-1120.png')})
      assert.deepEqual(errors, [])
      await context.close()
      console.log(`Passed ${tc.language}: 12 views, startup detection, switching, drafts, confirmation, persistence, layout`)
    }
  } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })

