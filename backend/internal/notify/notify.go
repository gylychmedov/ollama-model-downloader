// Package notify shows desktop notifications on this machine.
package notify

import (
	"context"
	"errors"
	"fmt"
	"os/exec"
	"runtime"
	"strings"
	"time"
)

const maxLen = 200

// Show displays a notification on this machine.
func Show(title, body string) error {
	title, body = clip(title), clip(body)
	var name string
	var args []string
	switch runtime.GOOS {
	case "darwin":
		name, args = "osascript", []string{
			"-e", "on run argv",
			"-e", "display notification (item 2 of argv) with title (item 1 of argv)",
			"-e", "end run", title, body}
	case "linux":
		name, args = "notify-send", []string{"--", title, body}
	default:
		return errors.New("desktop notifications are not supported on " + runtime.GOOS)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if out, err := exec.CommandContext(ctx, name, args...).CombinedOutput(); err != nil {
		return fmt.Errorf("%w: %s", err, strings.TrimSpace(string(out)))
	}
	return nil
}

func clip(s string) string {
	s = strings.TrimSpace(s)
	if r := []rune(s); len(r) > maxLen {
		return string(r[:maxLen-1]) + "…"
	}
	return s
}
