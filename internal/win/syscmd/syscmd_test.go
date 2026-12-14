package syscmd

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
)

func TestJSONUnicodeRoundTrip(t *testing.T) {
	script := `[pscustomobject]@{msg='中文 “quoted” ＂ ￥ ＼ 𠮷 café 🧪 C:\test\x'} | ConvertTo-Json -Compress`
	out, err := RunPSJSONContext(context.Background(), script)
	var value struct{ Msg string }
	if err != nil || json.Unmarshal([]byte(out), &value) != nil || value.Msg != `中文 “quoted” ＂ ￥ ＼ 𠮷 café 🧪 C:\test\x` {
		t.Fatalf("JSON transport changed text: %q (%v)", out, err)
	}
}

func TestCancelledReadDoesNotLaunchCommand(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err := RunQuickContext(ctx, "does-not-exist.exe")
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("cancellation lost: %v", err)
	}
}
