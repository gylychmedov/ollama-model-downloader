package downloader

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestLimiterCapsTotalRate(t *testing.T) {
	var l limiter
	l.setRate(1 << 20)
	start := time.Now()
	var wg sync.WaitGroup
	for range 4 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for range 4 {
				_ = l.wait(context.Background(), 64<<10)
			}
		}()
	}
	wg.Wait()
	// 1 MiB at 1 MiB/s; the last read is paid after it returns, so ~15/16 s.
	if d := time.Since(start); d < 850*time.Millisecond || d > 1500*time.Millisecond {
		t.Fatalf("took %s, want about 1s", d)
	}
}

func TestLimiterUnlimited(t *testing.T) {
	var l limiter
	start := time.Now()
	for range 1000 {
		_ = l.wait(context.Background(), 1<<20)
	}
	if d := time.Since(start); d > 50*time.Millisecond {
		t.Fatalf("unlimited wait took %s", d)
	}
}

func TestLimiterCancel(t *testing.T) {
	var l limiter
	l.setRate(1024)
	_ = l.wait(context.Background(), 1<<20)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	if err := l.wait(ctx, 1); err == nil {
		t.Fatal("expected context error")
	}
}

func TestFetchRangeHonorsLimit(t *testing.T) {
	data := make([]byte, 512<<10)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeContent(w, r, "blob", time.Time{}, bytes.NewReader(data))
	}))
	defer srv.Close()
	f, err := os.CreateTemp(t.TempDir(), "blob")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()

	m := &Manager{http: srv.Client()}
	m.SetSpeedLimit(256 << 10)
	j := &job{}
	var done atomic.Int64
	start := time.Now()
	if err := m.fetchRange(context.Background(), j, srv.URL, f, 0, int64(len(data))-1, &done); err != nil {
		t.Fatal(err)
	}
	if done.Load() != int64(len(data)) {
		t.Fatalf("got %d bytes", done.Load())
	}
	if d := time.Since(start); d < 1500*time.Millisecond {
		t.Fatalf("512 KiB at 256 KiB/s took only %s", d)
	}
}
