package api

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/dagdan/ai-model-downloader/internal/installer"
	"github.com/dagdan/ai-model-downloader/internal/library"
	"github.com/dagdan/ai-model-downloader/internal/ollama"
)

const summaryReadmeChars = 12000

type readmeSummary struct {
	Overview   string    `json:"overview"`
	Strengths  []string  `json:"strengths"`
	License    string    `json:"license"`
	UseCases   []string  `json:"useCases"`
	Caveats    []string  `json:"caveats"`
	Model      string    `json:"model"`
	ReadmeHash string    `json:"readmeHash"`
	Truncated  bool      `json:"truncated"`
	CreatedAt  time.Time `json:"createdAt"`
	Stale      bool      `json:"stale"`
}

type summaryEvent struct {
	Type    string         `json:"type"`
	Text    string         `json:"text,omitempty"`
	Summary *readmeSummary `json:"summary,omitempty"`
	Error   string         `json:"error,omitempty"`
}

var summaryFormat = map[string]any{
	"type": "object",
	"properties": map[string]any{
		"overview":  map[string]any{"type": "string"},
		"strengths": map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
		"license":   map[string]any{"type": "string"},
		"useCases":  map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
		"caveats":   map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
	},
	"required": []string{"overview", "strengths", "license", "useCases", "caveats"},
}

const summaryPrompt = `You summarize model documentation for people choosing a local AI model. Read the README of the Ollama model %q below and answer with JSON only.

Write every value in Turkish. Use only facts stated in the README and never guess.
- overview: one or two sentences on what the model is and who made it.
- strengths: up to 5 short points on what it does well, such as benchmarks, languages, context length or capabilities.
- license: the license name and any notable conditions, or "README'de belirtilmemiş" if the README does not say.
- useCases: up to 5 short points on recommended uses.
- caveats: up to 5 short points on limitations, hardware needs or license restrictions worth knowing. Use an empty list if there are none.

Short description: %s

README:
"""
%s
"""`

func summaryKey(name string) string { return "summary:" + name }

func readmeHash(text string) string {
	h := sha256.Sum256([]byte(text))
	return hex.EncodeToString(h[:8])
}

func (s *Server) getSummary(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("ns") + "/" + r.PathValue("name")
	raw, _, ok := s.store.CacheGet(r.Context(), summaryKey(name))
	var sum readmeSummary
	if !ok || json.Unmarshal(raw, &sum) != nil {
		writeJSON(w, 200, nil)
		return
	}
	if info, err := s.lib.Info(r.Context(), name); err == nil {
		sum.Stale = readmeHash(library.PlainText(info.Readme)) != sum.ReadmeHash
	}
	writeJSON(w, 200, sum)
}

// summarize asks an installed model for a Turkish summary of a library model's readme, streams progress as NDJSON and caches the result.
func (s *Server) summarize(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("ns") + "/" + r.PathValue("name")
	var body struct {
		Model string `json:"model"`
		Tag   string `json:"tag"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, 400, err)
		return
	}
	if !slices.Contains(installer.Installed(s.cfg.ModelsDir, s.reg.Host()), body.Model+":"+body.Tag) {
		writeError(w, 404, installer.ErrNotInstalled)
		return
	}
	info, err := s.lib.Info(r.Context(), name)
	if err != nil {
		writeError(w, http.StatusBadGateway, err)
		return
	}
	text := library.PlainText(info.Readme)
	if text == "" {
		writeError(w, 400, errors.New("this model has no readme to summarize"))
		return
	}
	sum := readmeSummary{Model: ollamaName(body.Model, body.Tag), ReadmeHash: readmeHash(text)}
	input := text
	if runes := []rune(input); len(runes) > summaryReadmeChars {
		input, sum.Truncated = string(runes[:summaryReadmeChars])+"\n[...]", true
	}

	send := ndjson(w)
	var out strings.Builder
	stats, err := s.ollama.Generate(r.Context(), ollama.Request{
		Model:   sum.Model,
		Prompt:  fmt.Sprintf(summaryPrompt, strings.TrimPrefix(name, "library/"), info.Summary, input),
		Format:  summaryFormat,
		Options: map[string]any{"temperature": 0.2, "num_ctx": 8192},
	}, func(c ollama.Chunk) error {
		if c.Thinking != "" {
			if err := send(summaryEvent{Type: "thinking", Text: c.Thinking}); err != nil {
				return err
			}
		}
		if c.Response != "" {
			out.WriteString(c.Response)
			return send(summaryEvent{Type: "token", Text: c.Response})
		}
		return nil
	})
	if err == nil && stats.DoneReason == "length" {
		err = errors.New("the model stopped before finishing the summary")
	}
	if err == nil {
		err = parseSummary(out.String(), &sum)
	}
	if err != nil {
		if r.Context().Err() == nil {
			_ = send(summaryEvent{Type: "error", Error: err.Error()})
		}
		return
	}
	sum.CreatedAt = time.Now().UTC()
	if raw, err := json.Marshal(sum); err == nil {
		s.store.CacheSet(r.Context(), summaryKey(name), raw)
	}
	_ = send(summaryEvent{Type: "done", Summary: &sum})
}

func parseSummary(raw string, sum *readmeSummary) error {
	var v struct {
		Overview  string   `json:"overview"`
		Strengths []string `json:"strengths"`
		License   string   `json:"license"`
		UseCases  []string `json:"useCases"`
		Caveats   []string `json:"caveats"`
	}
	if err := json.Unmarshal([]byte(raw), &v); err != nil {
		return fmt.Errorf("the model did not return a valid summary: %w", err)
	}
	sum.Overview, sum.License = strings.TrimSpace(v.Overview), strings.TrimSpace(v.License)
	sum.Strengths, sum.UseCases, sum.Caveats = cleanList(v.Strengths), cleanList(v.UseCases), cleanList(v.Caveats)
	if sum.Overview == "" && len(sum.Strengths) == 0 && len(sum.UseCases) == 0 {
		return errors.New("the model returned an empty summary")
	}
	return nil
}

func cleanList(items []string) []string {
	out := []string{}
	for _, it := range items {
		if it = strings.TrimSpace(strings.TrimLeft(strings.TrimSpace(it), "-•*")); it != "" {
			out = append(out, it)
		}
	}
	return out
}
