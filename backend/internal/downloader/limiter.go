package downloader

import (
	"context"
	"sync"
	"time"
)

const (
	maxReadSize = 256 << 10
	minReadSize = 16 << 10
)

// limiter caps the combined speed of all connections; a rate of 0 means unlimited.
type limiter struct {
	mu   sync.Mutex
	rate int64
	next time.Time
}

func (l *limiter) setRate(bps int64) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rate = max(bps, 0)
	l.next = time.Time{}
}

func (l *limiter) getRate() int64 {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.rate
}

// readSize keeps each read small enough that waits stay short at low limits.
func (l *limiter) readSize() int {
	r := l.getRate()
	if r == 0 {
		return maxReadSize
	}
	return int(min(max(r/8, minReadSize), maxReadSize))
}

func (l *limiter) wait(ctx context.Context, n int) error {
	l.mu.Lock()
	if l.rate == 0 {
		l.mu.Unlock()
		return nil
	}
	now := time.Now()
	if l.next.Before(now) {
		l.next = now
	}
	delay := l.next.Sub(now)
	l.next = l.next.Add(time.Duration(int64(n) * int64(time.Second) / l.rate))
	l.mu.Unlock()
	if delay <= 0 {
		return nil
	}
	t := time.NewTimer(delay)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}
