// Package reveal opens a path in the host's file manager (Finder, Explorer, or the Linux default).
package reveal

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

// ErrFailed wraps file manager errors so the API can map them to 502.
var ErrFailed = errors.New("show in folder failed")

// Open shows path in the file manager. A file, or a directory when selectIt is
// true, is selected in its parent folder; otherwise a directory is opened.
func Open(path string, selectIt bool) error {
	fi, err := os.Stat(path)
	if err != nil {
		return err
	}
	sel := selectIt || !fi.IsDir()
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		if sel {
			cmd = exec.Command("open", "-R", path)
		} else {
			cmd = exec.Command("open", path)
		}
	case "windows":
		if sel {
			cmd = exec.Command("explorer", "/select,"+path)
		} else {
			cmd = exec.Command("explorer", path)
		}
	default:
		if sel {
			path = filepath.Dir(path)
		}
		cmd = exec.Command("xdg-open", path)
	}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("%w: %v", ErrFailed, err)
	}
	go cmd.Wait()
	return nil
}

// Resolve joins rel onto root and rejects paths that escape root.
func Resolve(root, rel string) (string, error) {
	p := filepath.Join(root, filepath.FromSlash(rel))
	r, err := filepath.Rel(root, p)
	if err != nil || r == ".." || strings.HasPrefix(r, ".."+string(filepath.Separator)) {
		return "", fmt.Errorf("path outside models dir")
	}
	return p, nil
}

// Client opens paths inside the models dir in the file manager.
type Client struct {
	ModelsDir string
}

// Show reveals rel (relative to the models dir) in the file manager.
func (c Client) Show(_ context.Context, rel string, selectIt bool) error {
	p, err := Resolve(c.ModelsDir, rel)
	if err != nil {
		return err
	}
	return Open(p, selectIt)
}
