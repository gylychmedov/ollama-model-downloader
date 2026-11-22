package api

import (
	"encoding/json"
	"testing"

	"github.com/dagdan/ai-model-downloader/internal/ollama"
)

func TestCheckPlayground(t *testing.T) {
	user := func(content string, images ...string) []ollama.Message {
		return []ollama.Message{{Role: "user", Content: content, Images: images}}
	}
	weather := json.RawMessage(`{"type":"function","function":{"name":"get_weather","parameters":{}}}`)
	cases := []struct {
		name  string
		msgs  []ollama.Message
		tools []json.RawMessage
		ok    bool
	}{
		{"text", user("hi"), nil, true},
		{"image only", user("", "aGVsbG8="), nil, true},
		{"tool", user("weather?"), []json.RawMessage{weather}, true},
		{"no messages", nil, nil, false},
		{"empty last", user("  "), nil, false},
		{"bad role", []ollama.Message{{Role: "robot", Content: "x"}}, nil, false},
		{"bad image", user("x", "not base64!"), nil, false},
		{"too many images", user("x", "YQ==", "YQ==", "YQ==", "YQ==", "YQ=="), nil, false},
		{"tool without name", user("x"), []json.RawMessage{json.RawMessage(`{"type":"function","function":{}}`)}, false},
		{"tool not object", user("x"), []json.RawMessage{json.RawMessage(`[1]`)}, false},
	}
	for _, c := range cases {
		if err := checkPlayground(c.msgs, c.tools); (err == nil) != c.ok {
			t.Errorf("%s: got err %v, want ok=%v", c.name, err, c.ok)
		}
	}
}
