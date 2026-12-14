"""Regression checks with the project's simulated Wails API."""
import ast
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
dist = (root / "frontend/dist").resolve()
tree = ast.parse((root / "docs/capture_screens.py").read_text(encoding="utf-8"))
mock = next(ast.literal_eval(n.value) for n in tree.body if isinstance(n, ast.Assign)
            and any(isinstance(t, ast.Name) and t.id == "MOCK_JS" for t in n.targets))

def serve(route):
    url = urlsplit(route.request.url)
    path = (dist / (url.path.lstrip("/") or "index.html")).resolve()
    if url.hostname == "wintoolbox.test" and path.is_relative_to(dist) and path.is_file():
        route.fulfill(path=str(path))
    else:
        route.abort()

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width":960,"height":600})
    page.set_default_timeout(5000)
    page.route("**/*", serve)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script(mock + """
        localStorage.setItem('wintoolbox.language','zh-Hans');
        const read = Storage.prototype.getItem, write = Storage.prototype.setItem;
        Storage.prototype.getItem = function(k) {
            if (k === 'wintoolbox.autoDownload') throw new DOMException('Denied','SecurityError');
            return read.call(this,k);
        };
        Storage.prototype.setItem = function(k,v) {
            if (k === 'wintoolbox.autoDownload') throw new DOMException('Denied','SecurityError');
            return write.call(this,k,v);
        };
        const api = window.go.ui.App;
        window.writes = 0;
        api.ChangeAccountPassword=async()=>{window.writes++};
        if(location.search) api.GetStatus=async()=>{throw Error('offline')};
    """)
    page.goto("http://wintoolbox.test/", wait_until="networkidle")

    def menu(key):
        page.locator(f'[data-menu="{key}"]').click()
        page.locator(f'[data-view="{key}"]').wait_for()

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def accept():
        box = page.locator(".el-message-box")
        box.get_by_role("button", name="确定").click()
        box.wait_for(state="hidden")

    def input_number(value):
        field = page.locator(".app-main .el-input-number input").first
        field.fill(value)
        field.press("Tab")

    main = page.locator(".app-main")
    header = page.locator(".app-header")
    for width,height in [(800,500),(960,600),(1120,720),(1320,840)]:
        page.set_viewport_size({"width":width,"height":height})
        assert page.locator(".side-menu").evaluate("el=>el.scrollHeight<=el.clientHeight+1"), (width,height)
    page.set_viewport_size({"width":960,"height":600})
    menu("account")
    assert button("启用").is_disabled() and button("设为管理员").is_disabled()
    passwords = main.locator("input[type=password]")
    for i in range(2):
        passwords.nth(i).fill("mock")
    main.locator(".el-select__wrapper").first.click()
    page.get_by_role("option",name="ops",exact=True).click()
    assert passwords.evaluate_all("els=>els.length===2 && els.every(el=>!el.value)")
    for i in range(2):
        passwords.nth(i).fill("mock")
    menu("power")
    assert not header.get_by_role("button",name="刷新").count()
    assert "状态采集" not in header.inner_text()
    for value in ["0.5", ""]:
        input_number(value)
        button("关机").click()
        assert page.locator(".el-message-box").count()==0
    input_number("0")
    button("关机").click()
    dialog = page.locator(".el-message-box")
    assert "立即" in dialog.inner_text()
    dialog.get_by_role("button",name="取消").click()
    dialog.wait_for(state="hidden")
    menu("account")
    assert passwords.evaluate_all("els=>els.length===2 && els.every(el=>!el.value)")
    for i in range(2):
        passwords.nth(i).fill("mock")
    page.evaluate("""()=>{let a=window.go.ui.App, original=a.GetModuleStatus;
      a.GetModuleStatus=()=>new Promise(resolve=>window.finish=()=>{
        a.GetModuleStatus=original; resolve({accounts:[{name:'B',enabled:true}]})})}""")
    header.get_by_role("button",name="刷新").click()
    page.wait_for_function("!!window.finish")
    assert button("修改密码").is_disabled()
    page.evaluate("finish()")
    page.wait_for_function("document.querySelectorAll('input[type=password]')[0].value===''")
    assert page.evaluate("window.writes===0")
    page.evaluate("""()=>{const api=window.go.ui.App;
        window.originalSafety=api.GetRdpSafetyStatus;
        api.GetRdpSafetyStatus=async()=>({session:{known:true,remote:false},pending:false,
          port:0,listening:false,service:'unknown',profiles:'unknown',warnings:['unavailable']})}""")
    menu("rdp")
    main.get_by_role("tab",name="访问限制").click()
    main.get_by_text("连接状态未确认",exact=True).wait_for()
    main.get_by_role("textbox",name="允许连接的 IP（白名单）").fill("203.0.113.8")
    assert button("保存访问限制").is_disabled()
    main.get_by_role("tab",name="连接设置").click()
    assert button("保存端口").is_disabled()
    main.get_by_role("tab",name="访问限制").click()
    page.evaluate("()=>{window.go.ui.App.GetRdpSafetyStatus=window.originalSafety}")
    button("检查连接状态").click()
    main.get_by_text("连接状态未确认",exact=True).wait_for(state="hidden")
    menu("firewall")
    input_number("8080.9")
    button("放行").click()
    assert page.locator(".el-message-box").count()==0
    page.evaluate("""()=>{const api=window.go.ui.App, get=api.GetFirewallRules;
        window.reads=0;api.GetFirewallRules=()=>{window.reads++;return get()}}""")
    input_number("8080")
    button("放行").click()
    accept()
    page.locator(".operation-status.completed").wait_for()
    assert page.evaluate("window.reads")==1
    menu("defender")
    button("关闭实时防护").click()
    accept()
    page.locator(".operation-status.warning").wait_for()
    assert "当前状态与操作目标不符" in page.locator(".operation-status").inner_text()
    menu("selfupdate")
    main.locator(".el-checkbox").click()
    assert "状态采集" in header.inner_text()
    page.evaluate("()=>{window.go.ui.App.CheckAppUpdate=async()=>{throw Error('offline')}}")
    button("检查更新").click()
    main.get_by_text("检查失败",exact=True).wait_for()
    main.get_by_text("无更高版本",exact=True).wait_for(state="hidden")
    assert "无更高版本" not in main.inner_text() and "状态采集" not in header.inner_text()
    assert button("安装并重启").is_disabled()
    menu("network")
    page.evaluate("""()=>{const api=window.go.ui.App;
        api.TraceNetwork=()=>new Promise(r=>window.finishTrace=r);
        api.StopNetworkTrace=async()=>{window.finishTrace({status:'stopped',roundsCompleted:1,rounds:4});return true}}""")
    main.get_by_role("textbox",name="目标地址").fill("example.com")
    button("高级诊断").click()
    button("运行 MTR").click()
    page.wait_for_function("!!window.finishTrace")
    menu("power")
    menu("network")
    button("高级诊断").click()
    button("运行 MTR").wait_for(state="hidden")
    button("停止 MTR").click()
    button("停止 MTR").wait_for(state="hidden")
    assert button("开始检查").is_enabled()
    menu("systemlogs")
    header.get_by_text("状态采集",exact=False).first.wait_for()
    main.get_by_role("button",name="清空结果",exact=True).click()
    assert "状态采集" not in header.inner_text()
    page.goto("http://wintoolbox.test/?offline",wait_until="networkidle")
    menu("defender")
    assert "运行中" not in main.inner_text() and not button("关闭实时防护").count()
    main.get_by_role("alert").wait_for()
    header.get_by_role("button",name="刷新").click()
    button("关闭实时防护").wait_for()
    assert button("关闭实时防护").is_enabled()
    page.evaluate("()=>{window.go.ui.App.GetModuleStatus=async()=>{throw Error('offline')}}")
    header.get_by_role("button",name="刷新").click()
    main.get_by_role("alert").wait_for()
    assert button("关闭实时防护").is_disabled()
    assert not errors,errors
    browser.close()
    print("Passed storage, account, numeric, refresh, verification, update and MTR regressions")
