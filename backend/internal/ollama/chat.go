package ollama

import (
	"context"
	"encoding/json"
	"fmt"
)

type ToolCall struct {
	Function struct {
		Name      string          `json:"name"`
		Arguments json.RawMessage `json:"arguments"`
	} `json:"function"`
}

type Message struct {
	Role      string     `json:"role"`
	Content   string     `json:"content"`
	Images    []string   `json:"images,omitempty"`
	ToolCalls []ToolCall `json:"tool_calls,omitempty"`
	ToolName  string     `json:"tool_name,omitempty"`
}

type ChatRequest struct {
	Model    string            `json:"model"`
	Messages []Message         `json:"messages"`
	Tools    []json.RawMessage `json:"tools,omitempty"`
	Options  map[string]any    `json:"options,omitempty"`
	Stream   bool              `json:"stream"`
}

type ChatChunk struct {
	Content   string     `json:"content,omitempty"`
	Thinking  string     `json:"thinking,omitempty"`
	ToolCalls []ToolCall `json:"tool_calls,omitempty"`
}

// Chat streams one assistant turn for a conversation that may carry images and tool definitions.
func (c *Client) Chat(ctx context.Context, r ChatRequest, onChunk func(ChatChunk) error) (Stats, error) {
	r.Stream = true
	return c.stream(ctx, "/api/chat", r, func(raw []byte) (bool, error) {
		var l struct {
			Message ChatChunk `json:"message"`
		}
		if err := json.Unmarshal(raw, &l); err != nil {
			return false, fmt.Errorf("bad response from ollama: %w", err)
		}
		m := l.Message
		if m.Content == "" && m.Thinking == "" && len(m.ToolCalls) == 0 {
			return false, nil
		}
		return true, onChunk(m)
	})
}
