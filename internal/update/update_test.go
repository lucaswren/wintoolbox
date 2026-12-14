package update

import (
	"errors"
	"strings"
	"testing"
)

func TestCorruptSnapshotRejectedBeforeRestore(t *testing.T) {
	for _, bad := range []map[string]uint32{{"HadSvc_wuauserv": 2}, {"Svc_wuauserv": 99}, {"Task_0": 99}} {
		if validateSnapshot(bad) == nil {
			t.Fatalf("accepted corrupt backup: %v", bad)
		}
	}
	if err := validateSnapshot(map[string]uint32{"HadNoAutoUpdate": 1, "NoAutoUpdate": 1, "Svc_wuauserv": 4, "Task_0": 2}); err != nil {
		t.Fatal(err)
	}
}

func TestTaskFailuresRemainVisible(t *testing.T) {
	for _, enable := range []bool{true, false} {
		want := uint32(0)
		flag := "/Disable"
		if enable {
			want = 1
			flag = "/Enable"
		}
		names := updateTaskNames
		writes := map[string]int{}
		read := func(task string) (uint32, error) {
			switch task {
			case names[0]:
				return 2, nil
			case names[1]:
				return want, nil
			case names[2]:
				return 0, errors.New("unreadable")
			case names[5]:
				if writes[task] > 0 {
					return want, nil
				}
			}
			return 1 - want, nil
		}
		run := func(cmd string, args ...string) (string, error) {
			if cmd != "schtasks" || args[3] != flag {
				t.Fatalf("unexpected command %v", args)
			}
			task := args[2]
			writes[task]++
			if task == names[3] {
				return "", errors.New("denied")
			}
			return "", nil
		}
		err := setUpdateTasks(enable, read, run)
		if err == nil || len(writes) != 3 || writes[names[5]] != 1 {
			t.Fatalf("writes=%v err=%v", writes, err)
		}
		for i, name := range names {
			if strings.Contains(err.Error(), name) != (i >= 2 && i <= 4) {
				t.Fatalf("unexpected result: %v", err)
			}
		}
	}
}

func TestServiceFailuresRemainVisible(t *testing.T) {
	for _, enable := range []bool{false, true} {
		names := updateServices
		starts := map[string]string{}
		read := func(name string) string {
			switch name {
			case names[0]:
				return "n/a"
			case names[1]:
				return "unknown"
			case names[3]:
				return "auto"
			}
			if starts[name] != "" {
				return starts[name]
			}
			return "manual"
		}
		configure := func(name, start string) error {
			starts[name] = start
			if name == names[2] {
				return errors.New("config denied")
			}
			return nil
		}
		change := func(name string, start bool) error {
			if name == names[4] {
				return errors.New("transition denied")
			}
			return nil
		}
		err := configureUpdateServices(enable, read, configure, change)
		if err == nil || len(starts) != 3 || starts[names[0]] != "" || starts[names[1]] != "" {
			t.Fatalf("starts=%v err=%v", starts, err)
		}
		for _, part := range []string{names[1], "config denied", names[3], "transition denied"} {
			if !strings.Contains(err.Error(), part) {
				t.Fatalf("missing %s in %v", part, err)
			}
		}
	}
}

func TestServiceRoundTrip(t *testing.T) {
	values := map[string]string{}
	for _, enable := range []bool{false, true} {
		transitions := 0
		err := configureUpdateServices(enable, func(name string) string { return values[name] }, func(name, start string) error {
			if start == "demand" {
				start = "manual"
			}
			values[name] = start
			return nil
		}, func(name string, start bool) error {
			if start != enable {
				t.Fatal("incorrect transition")
			}
			transitions++
			return nil
		})
		if err != nil || (!enable && transitions != len(updateServices)) || (enable && transitions != 3) {
			t.Fatalf("transitions=%d err=%v", transitions, err)
		}
	}
}
