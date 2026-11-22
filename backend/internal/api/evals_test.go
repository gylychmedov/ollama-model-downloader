package api

import (
	"strings"
	"testing"

	"github.com/dagdan/ai-model-downloader/internal/store"
)

func TestParseVerdict(t *testing.T) {
	cases := []struct {
		raw   string
		score int
		ok    bool
	}{
		{`{"score":8,"reason":" close "}`, 8, true},
		{`{"score":6.6,"reason":"x"}`, 7, true},
		{`{"score":10,"reason":""}`, 10, true},
		{`{"score":0,"reason":"x"}`, 0, false},
		{`{"score":11,"reason":"x"}`, 0, false},
		{`not json`, 0, false},
	}
	for _, c := range cases {
		score, _, err := parseVerdict(c.raw)
		if (err == nil) != c.ok || score != c.score {
			t.Errorf("%s: got %d, %v; want %d, ok=%v", c.raw, score, err, c.score, c.ok)
		}
	}
}

func TestCleanEvalCase(t *testing.T) {
	c := store.EvalCase{Category: "  ", Question: " 2+2? ", Expected: " 4 "}
	if err := cleanEvalCase(&c); err != nil || c.Category != "General" || c.Question != "2+2?" || c.Expected != "4" {
		t.Errorf("got %+v, %v", c, err)
	}
	for _, bad := range []store.EvalCase{
		{Question: "q"},
		{Expected: "e"},
		{Category: strings.Repeat("x", 61), Question: "q", Expected: "e"},
		{Question: strings.Repeat("x", evalMaxText+1), Expected: "e"},
	} {
		if err := cleanEvalCase(&bad); err == nil {
			t.Errorf("%+v: want an error", bad)
		}
	}
}

func TestCheckEvalModels(t *testing.T) {
	installed := []string{"library/gemma3:4b", "library/gemma3:27b", "library/qwen3:1.7b"}
	small, big, missing := evalModel{"library/gemma3", "4b"}, evalModel{"library/gemma3", "27b"}, evalModel{"library/llama3", "8b"}
	cases := []struct {
		name   string
		models []evalModel
		judge  evalModel
		ok     bool
	}{
		{"ok", []evalModel{small, {"library/qwen3", "1.7b"}}, big, true},
		{"judge also tested", []evalModel{small, big}, big, true},
		{"none", nil, big, false},
		{"missing model", []evalModel{missing}, big, false},
		{"missing judge", []evalModel{small}, missing, false},
		{"twice", []evalModel{small, small}, big, false},
		{"too many", []evalModel{small, small, small, small, small, small, small, small, small}, big, false},
	}
	for _, c := range cases {
		if err := checkEvalModels(c.models, c.judge, installed); (err == nil) != c.ok {
			t.Errorf("%s: got %v, want ok=%v", c.name, err, c.ok)
		}
	}
}
