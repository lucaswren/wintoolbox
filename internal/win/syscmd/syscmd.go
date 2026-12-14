package syscmd

import (
	"bytes"
	"context"
	"fmt"
	"os/exec"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	defaultRunTimeout = 45 * time.Second
	defaultPSTimeout  = 90 * time.Second
	quickRunTimeout   = 8 * time.Second
	quickPSTimeout    = 12 * time.Second
)

// Bound command concurrency across overlapping module collectors.
var commandSlots = make(chan struct{}, 6)

// RunPSContext bounds a mutation by both the caller's budget and 30 seconds.
func RunPSContext(ctx context.Context, script string) (string, error) {
	return runContext(ctx, 30*time.Second, "powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script)
}

func RunQuickContext(ctx context.Context, name string, args ...string) (string, error) {
	return runContext(ctx, quickRunTimeout, name, args...)
}

func RunPSQuickContext(ctx context.Context, script string) (string, error) {
	return runContext(ctx, quickPSTimeout, "powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script)
}

// Run runs a command hidden and returns combined stdout/stderr text.
func Run(name string, args ...string) (string, error) {
	return runWithTimeout(defaultRunTimeout, name, args...)
}

// RunQuick runs a command with a short timeout (best-effort / non-critical paths).
func RunQuick(name string, args ...string) (string, error) {
	return runWithTimeout(quickRunTimeout, name, args...)
}

// RunPS runs a PowerShell command hidden.
func RunPS(script string) (string, error) {
	return runWithTimeout(defaultPSTimeout, "powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script)
}

// RunPSQuick runs PowerShell with a short timeout.
func RunPSQuick(script string) (string, error) {
	return runWithTimeout(quickPSTimeout, "powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script)
}

func runWithTimeout(timeout time.Duration, name string, args ...string) (string, error) {
	return runContext(context.Background(), timeout, name, args...)
}

func runContext(parent context.Context, timeout time.Duration, name string, args ...string) (string, error) {
	return runCommand(parent, timeout, false, name, args...)
}

// RunPSJSONContext transports one JSON document without console code-page
// conversion. Windows PowerShell can otherwise lose Unicode or change quotes
// and backslashes after ConvertTo-Json has already escaped the text.
func RunPSJSONContext(ctx context.Context, script string) (string, error) {
	wrapped := "$document = & {\n" + script + "\n}\n" + `
if ($document -isnot [string]) { throw 'Expected a single JSON document' }
$payload = [System.Text.Encoding]::UTF8.GetBytes($document)
$stream = [Console]::OpenStandardOutput()
$stream.Write($payload, 0, $payload.Length)
$stream.Flush()`
	return runCommand(ctx, 30*time.Second, true, "powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", wrapped)
}

func runCommand(parent context.Context, timeout time.Duration, jsonOutput bool, name string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(parent, timeout)
	defer cancel()
	select {
	case commandSlots <- struct{}{}:
		defer func() { <-commandSlots }()
	case <-ctx.Done():
		return "", ctx.Err()
	}

	cmd := exec.CommandContext(ctx, name, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	var buf, diagnostics bytes.Buffer
	cmd.Stdout = &buf
	cmd.Stderr = &buf
	if jsonOutput {
		cmd.Stderr = &diagnostics
	}
	err := cmd.Run()
	if jsonOutput {
		if err == nil && ctx.Err() == nil && diagnostics.Len() == 0 {
			return buf.String(), nil
		}
		// Never include partial event data in an error message.
		if err == nil {
			err = fmt.Errorf("PowerShell returned a diagnostic")
		}
		buf = diagnostics
	}
	out := decodeACP(buf.Bytes())
	if ctx.Err() != nil {
		msg := strings.TrimSpace(out)
		if msg == "" {
			msg = fmt.Sprintf("命令超时（%v）", timeout)
		} else {
			msg = fmt.Sprintf("命令超时（%v）: %s", timeout, msg)
		}
		return out, fmt.Errorf("%s: %w", msg, ctx.Err())
	}
	if err != nil {
		msg := strings.TrimSpace(out)
		if msg == "" {
			msg = err.Error()
		}
		return out, fmt.Errorf("%s", msg)
	}
	return out, nil
}

func decodeACP(b []byte) string {
	if len(b) == 0 {
		return ""
	}
	kernel32 := windows.NewLazySystemDLL("kernel32.dll")
	multiByteToWideChar := kernel32.NewProc("MultiByteToWideChar")
	const cpACP = 0
	r0, _, _ := multiByteToWideChar.Call(cpACP, 0, uintptr(unsafe.Pointer(&b[0])), uintptr(len(b)), 0, 0)
	needed := int(r0)
	if needed <= 0 {
		return string(b)
	}
	wide := make([]uint16, needed)
	multiByteToWideChar.Call(
		cpACP, 0,
		uintptr(unsafe.Pointer(&b[0])), uintptr(len(b)),
		uintptr(unsafe.Pointer(&wide[0])), uintptr(needed),
	)
	return windows.UTF16ToString(wide)
}
