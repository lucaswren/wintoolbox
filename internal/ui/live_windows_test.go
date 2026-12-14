//go:build windows && livecheck

package ui

import (
	"flag"
	"fmt"
	"io"
	"net"
	"os"
	"strings"
	"testing"
	"time"
	"wintoolbox/internal/win/elevate"
	"wintoolbox/internal/win/webview2rt"
)

// Invoked explicitly on a Windows workstation. Do not log addresses, identities or event contents.
func TestLiveWindowsReadback(t *testing.T) {
	a := NewApp()
	t.Logf("admin=%t runtime=%s app=%s", elevate.IsAdmin(), webview2rt.Version(), a.GetAppInfo().Version)
	show := func(t *testing.T, s Status) {
		t.Helper()
		t.Logf("os=%s build=%s cpu=%d disks=%d accounts=%d warnings=%d", s.Overview.OSName, s.Overview.OSBuild, s.Overview.CPUCores, len(s.Overview.DiskSpace), len(s.Accounts), len(s.Warnings))
		t.Logf("unknown: guest=%t auto=%t lockout=%t password=%t complexity=%t rdp=%t nla=%t risk=%t ping=%t defender=%t time=%t update=%t smb=%t winrm=%t anonymous=%t", s.GuestUnknown, s.AutoLogonUnknown, s.LockoutUnknown, s.PasswordUnknown, s.PasswordComplexityUnknown, !s.RdpAvailable, s.RdpNLAUnknown, s.RiskPortsUnknown, s.PingState == "unknown", s.DefenderUnknown, s.TimeUnknown, s.UpdateUnknown, s.Smb1Unknown, s.WinRMUnknown, s.AnonymousUnknown)
	}
	t.Run("status", func(t *testing.T) {
		s, err := a.GetStatus(true)
		if err != nil {
			t.Fatal(err)
		}
		show(t, s)
		if s.Overview.CPUCores < 1 || len(s.Overview.DiskSpace) == 0 || s.Overview.MemoryTotalGB <= 0 || len(s.Accounts) == 0 {
			t.Error("incomplete overview or account list")
		}
		for _, key := range []string{"overview", "account", "rdp", "firewall", "harden", "defender", "time", "update"} {
			start := time.Now()
			x, err := a.GetModuleStatus(key, true)
			t.Logf("%s %s warnings=%d", key, time.Since(start).Round(time.Millisecond), len(x.Warnings))
			if err != nil {
				t.Error(key, err)
				continue
			}
			switch key {
			case "overview":
				if x.Overview.OSBuild != s.Overview.OSBuild {
					t.Error("build mismatch")
				}
			case "account":
				if len(x.Accounts) != len(s.Accounts) {
					t.Error("account count mismatch")
				}
			case "time":
				if x.TimeZone != s.TimeZone {
					t.Error("zone mismatch")
				}
			case "firewall":
				t.Logf("unknown profiles=%t ping=%t risk=%t", x.FirewallDomain == "未知", x.PingState == "unknown", x.RiskPortsUnknown)
			case "harden":
				t.Logf("unknown smb=%t winrm=%t anonymous=%t", x.Smb1Unknown, x.WinRMUnknown, x.AnonymousUnknown)
			case "defender":
				t.Logf("unknown defender=%t", x.DefenderUnknown)
			}
		}
	})
	t.Run("details", func(t *testing.T) {
		d, e := a.GetOverviewDetail()
		t.Logf("disks=%d gpus=%d activationKnown=%t", len(d.PhysicalDisks), len(d.GPUs), d.ActivationStatus != "-")
		if e != nil {
			t.Error(e)
		}
		h, e := a.GetSystemHealth()
		t.Logf("services=%d boot=%t partial=%t", len(h.Services), h.BootTime != "", h.EventsPartial)
		if e != nil {
			t.Error(e)
		}
		z, e := a.GetTimeZones()
		t.Logf("timezones=%d", len(z))
		if e != nil || len(z) == 0 {
			t.Error("timezones unavailable")
		}
		r, e := a.GetFirewallRules()
		t.Logf("managed rules=%d", len(r))
		if e != nil {
			t.Error(e)
		}
	})
	t.Run("events", func(t *testing.T) {
		s, e := a.GetSystemEventReport(7, 300)
		t.Logf("system records=%d warnings=%d", len(s.Events), len(s.Warnings))
		if e != nil || s.CollectedAt == "" {
			t.Error("system log read failed", e)
		}
		for _, days := range []int{1, 30, 90} {
			report, err := a.GetSystemEventReport(days, 1000)
			t.Logf("system days=%d records=%d truncated=%t", days, len(report.Events), report.Truncated)
			if err != nil || report.CollectedAt == "" || report.Summary.Total != len(report.Events) {
				t.Error("system timeline invalid", err)
			}
		}
		r, e := a.GetRdpLoginReport(7, 300)
		t.Logf("login records=%d warnings=%d partial=%t", len(r.Events), len(r.Warnings), r.Partial)
		if e != nil || r.CollectedAt == "" {
			t.Error("login report failed", e)
		}
	})
	t.Run("loopback", func(t *testing.T) {
		v, e := a.GetNetworkSources()
		t.Logf("network sources=%d", len(v))
		if e != nil {
			t.Error(e)
		}
		for _, host := range []string{"127.0.0.1", "::1"} {
			t.Run(host, func(t *testing.T) {
				l, e := net.Listen("tcp", net.JoinHostPort(host, "0"))
				if e != nil {
					t.Fatal(e)
				}
				defer l.Close()
				port := l.Addr().(*net.TCPAddr).Port
				go func() {
					for {
						c, err := l.Accept()
						if err != nil {
							return
						}
						c.Close()
					}
				}()
				st, e := a.CheckLocalListener(port)
				if st != "loopback-only" || e != nil {
					t.Error("bound listener", st, e)
				}
				b, e := a.CheckNetwork(host, port, 3, "")
				t.Logf("ping=%d/%d tcp=%d/%d", b.Received, b.Sent, b.TCPStats.Successes, b.TCPStats.Attempts)
				if e != nil || b.TCP != "connected" || b.TCPStats.Successes != 3 || b.Received == 0 {
					t.Error("loopback failed", e)
				}
				l.Close()
				st, e = a.CheckLocalListener(port)
				if st != "not-listening" || e != nil {
					t.Error("closed listener", st, e)
				}
				b, e = a.CheckNetwork(host, port, 1, "")
				if e != nil || b.TCP != "refused" {
					t.Error("closed port", b.TCP, e)
				}
				r, e := a.TraceNetwork(host, 1, "")
				if e != nil || !r.Reached {
					t.Error("loopback trace", r.Status, e)
				}
				done := make(chan string, 1)
				go func() { r, _ := a.TraceNetwork(host, 10, ""); done <- r.Status }()
				for range 100 {
					if a.StopNetworkTrace() {
						break
					}
					time.Sleep(time.Millisecond)
				}
				if state := <-done; state != "stopped" {
					t.Error("trace stop", state)
				}
			})
		}
	})
	t.Run("online", func(t *testing.T) {
		info, e := a.CheckAppUpdate()
		t.Logf("latest=%s available=%t", info.LatestVersion, info.HasUpdate)
		if e != nil {
			t.Error(e)
		}
		validSamples := 0
		for _, server := range []string{"time.windows.com", "ntp.aliyun.com", "ntp.tencent.com", "cn.pool.ntp.org", "ntp.ntsc.ac.cn", "time.nist.gov"} {
			_, err := a.TestNTPServer(server)
			t.Logf("NTP %s sample=%t", server, err == nil)
			if err == nil {
				validSamples++
			}
		}
		if validSamples == 0 {
			t.Error("no NTP sample from any preset")
		}
		rows, e := a.CheckPublicEgress("")
		if e != nil {
			t.Error(e)
		}
		for _, row := range rows {
			t.Logf("IPv%d status=%s", row.Family, row.Status)
		}
	})
}

var adminReport = flag.String("admin-report", "", "new file for aggregate readback results")

// Do not include identities, event contents, addresses or raw provider errors.
func TestLiveAdminReadback(t *testing.T) {
	if !elevate.IsAdmin() {
		t.Fatal("administrator token required")
	}
	var out io.Writer = io.Discard
	if *adminReport != "" {
		f, err := os.OpenFile(*adminReport, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			t.Fatal(err)
		}
		defer f.Close()
		out = f
	}
	check := func(name string, ok bool) {
		if _, err := fmt.Fprintf(out, "%s=%t\n", name, ok); err != nil {
			t.Fatal(err)
		}
		if !ok {
			t.Error(name)
		}
	}
	check("elevated", true)
	a := NewApp()
	s, err := a.GetModuleStatus("account", true)
	check("passwordPolicy", err == nil && !s.PasswordUnknown)
	check("complexityKnown", err == nil && !s.PasswordComplexityUnknown)
	check("accountStatus", err == nil && !s.GuestUnknown && !s.AutoLogonUnknown && !s.LockoutUnknown)
	for _, days := range []int{1, 7, 30, 90} {
		report, err := a.GetRdpLoginReport(days, 1000)
		fmt.Fprintf(out, "days=%d records=%d partial=%t truncated=%t\n", days, len(report.Events), report.Partial, report.Truncated)
		check("loginReport", err == nil && !report.Partial && report.CollectedAt != "" && report.Summary.Total == len(report.Events))
	}
	_, err = a.GetRdpHistory()
	check("historyRead", err == nil)
	start := time.Now()
	safety, err := a.GetRdpSafetyStatus()
	msg := fmt.Sprint(err)
	fmt.Fprintf(out, "duration=%s known=%t busy=%t timeout=%t json=%t warnings=%d\n", time.Since(start).Round(time.Millisecond), safety.Session.Known, strings.Contains(msg, "Another RDP"), strings.Contains(msg, "超时"), strings.Contains(msg, "json") || strings.Contains(msg, "invalid character"), len(safety.Warnings))
	check("sessionStatus", err == nil && safety.Session.Known)
	check("sessionHealth", safety.Port > 0 && safety.Service != "" && safety.Service != "unknown" && safety.Profiles != "" && safety.Profiles != "unknown")
	s, err = a.GetStatus(true)
	check("fullStatus", err == nil && len(s.Warnings) == 0)
	check("rdp", s.RdpAvailable && !s.RdpNLAUnknown)
	check("firewall", !s.RiskPortsUnknown && s.PingState != "unknown")
	check("hardening", !s.Smb1Unknown && !s.WinRMUnknown && !s.AnonymousUnknown)
	check("defender", !s.DefenderUnknown)
	check("time", !s.TimeUnknown)
	check("updates", !s.UpdateUnknown)
	health, err := a.GetSystemHealth()
	check("health", err == nil && !health.EventsPartial && len(health.Services) > 0)
	_, err = a.GetFirewallRules()
	check("managedRules", err == nil)
	check("complete", !t.Failed())
}
