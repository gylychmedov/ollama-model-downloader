package api

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"

	"github.com/dagdan/ai-model-downloader/internal/installer"
	"github.com/dagdan/ai-model-downloader/internal/ollama"
)

const (
	playgroundMaxBody   = 48 << 20
	playgroundMaxImages = 4
)

type playgroundEvent struct {
	Type  string           `json:"type"`
	Text  string           `json:"text,omitempty"`
	Call  *ollama.ToolCall `json:"call,omitempty"`
	Stats *ollama.Stats    `json:"stats,omitempty"`
	Error string           `json:"error,omitempty"`
}

// playground runs one chat turn with images or tools and streams NDJSON events: thinking, token, tool_call, done or error.
func (s *Server) playground(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Model    string            `json:"model"`
		Tag      string            `json:"tag"`
		Messages []ollama.Message  `json:"messages"`
		Tools    []json.RawMessage `json:"tools"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, playgroundMaxBody)).Decode(&body); err != nil {
		writeError(w, 400, err)
		return
	}
	if err := checkPlayground(body.Messages, body.Tools); err != nil {
		writeError(w, 400, err)
		return
	}
	if !slices.Contains(installer.Installed(s.cfg.ModelsDir, s.reg.Host()), body.Model+":"+body.Tag) {
		writeError(w, 404, installer.ErrNotInstalled)
		return
	}

	send := ndjson(w)
	stats, err := s.ollama.Chat(r.Context(), ollama.ChatRequest{Model: ollamaName(body.Model, body.Tag), Messages: body.Messages, Tools: body.Tools}, func(c ollama.ChatChunk) error {
		if c.Thinking != "" {
			if err := send(playgroundEvent{Type: "thinking", Text: c.Thinking}); err != nil {
				return err
			}
		}
		if c.Content != "" {
			if err := send(playgroundEvent{Type: "token", Text: c.Content}); err != nil {
				return err
			}
		}
		for i := range c.ToolCalls {
			if err := send(playgroundEvent{Type: "tool_call", Call: &c.ToolCalls[i]}); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		if r.Context().Err() == nil {
			_ = send(playgroundEvent{Type: "error", Error: err.Error()})
		}
		return
	}
	_ = send(playgroundEvent{Type: "done", Stats: &stats})
}

func checkPlayground(msgs []ollama.Message, tools []json.RawMessage) error {
	if len(msgs) == 0 {
		return errors.New("no messages to send")
	}
	images := 0
	for _, m := range msgs {
		switch m.Role {
		case "system", "user", "assistant", "tool":
		default:
			return fmt.Errorf("unknown message role %q", m.Role)
		}
		for _, img := range m.Images {
			if _, err := base64.StdEncoding.DecodeString(img); err != nil {
				return errors.New("an image is not valid base64")
			}
		}
		images += len(m.Images)
	}
	if images > playgroundMaxImages {
		return fmt.Errorf("send at most %d images", playgroundMaxImages)
	}
	if last := msgs[len(msgs)-1]; strings.TrimSpace(last.Content) == "" && len(last.Images) == 0 {
		return errors.New("the last message is empty")
	}
	for i, raw := range tools {
		var t struct {
			Type     string `json:"type"`
			Function struct {
				Name string `json:"name"`
			} `json:"function"`
		}
		if err := json.Unmarshal(raw, &t); err != nil {
			return fmt.Errorf("tool %d is not a JSON object: %w", i+1, err)
		}
		if t.Type != "function" || strings.TrimSpace(t.Function.Name) == "" {
			return fmt.Errorf(`tool %d needs "type": "function" and a function name`, i+1)
		}
	}
	return nil
}
