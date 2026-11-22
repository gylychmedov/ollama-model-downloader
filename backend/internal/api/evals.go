package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/dagdan/ai-model-downloader/internal/installer"
	"github.com/dagdan/ai-model-downloader/internal/ollama"
	"github.com/dagdan/ai-model-downloader/internal/store"
)

const (
	evalMaxModels    = 8
	evalMaxText      = 8000
	evalAnswerTokens = 1024
)

type evalModel struct {
	Model string `json:"model"`
	Tag   string `json:"tag"`
}

func (m evalModel) key() string { return m.Model + ":" + m.Tag }

type evalEvent struct {
	Type   string            `json:"type"`
	CaseID int64             `json:"caseId,omitempty"`
	Model  string            `json:"model,omitempty"`
	Phase  string            `json:"phase,omitempty"`
	Result *store.EvalResult `json:"result,omitempty"`
	Error  string            `json:"error,omitempty"`
}

var verdictFormat = map[string]any{
	"type": "object",
	"properties": map[string]any{
		"score":  map[string]any{"type": "integer", "minimum": 1, "maximum": 10},
		"reason": map[string]any{"type": "string"},
	},
	"required": []string{"score", "reason"},
}

const judgePrompt = `You are a strict, fair grader. Compare a model's answer with the reference answer to the question below and answer with JSON only.

score is an integer from 1 to 10:
- 10: correct and complete, says everything the reference says that matters.
- 7-9: correct, with small omissions or minor inaccuracies.
- 4-6: partly correct, or correct but missing important parts.
- 1-3: wrong, off-topic, refuses or is empty.
Judge meaning, not wording, style or length. Extra details are fine unless they are wrong. If the question asks for a language or format, an answer that ignores it loses points.
reason: one or two sentences explaining the score, in the language of the question.

Question:
"""
%s
"""

Reference answer:
"""
%s
"""

Model answer:
"""
%s
"""`

func (s *Server) listEvals(w http.ResponseWriter, r *http.Request) {
	cases, err := s.store.EvalCases(r.Context())
	if err != nil {
		writeError(w, 500, err)
		return
	}
	results, err := s.store.EvalResults(r.Context())
	if err != nil {
		writeError(w, 500, err)
		return
	}
	writeJSON(w, 200, map[string]any{"cases": cases, "results": results})
}

func (s *Server) saveEvalCase(w http.ResponseWriter, r *http.Request) {
	var c store.EvalCase
	if err := json.NewDecoder(r.Body).Decode(&c); err != nil {
		writeError(w, 400, err)
		return
	}
	if err := cleanEvalCase(&c); err != nil {
		writeError(w, 400, err)
		return
	}
	var err error
	if r.Method == http.MethodPut {
		if c.ID, err = parseID(r); err != nil {
			writeError(w, 400, err)
			return
		}
		err = s.store.UpdateEvalCase(r.Context(), &c)
	} else {
		err = s.store.CreateEvalCase(r.Context(), &c)
	}
	if err != nil {
		writeError(w, statusFor(err), err)
		return
	}
	writeJSON(w, 200, c)
}

func (s *Server) deleteEvalCase(w http.ResponseWriter, r *http.Request) {
	id, err := parseID(r)
	if err != nil {
		writeError(w, 400, err)
		return
	}
	if err := s.store.DeleteEvalCase(r.Context(), id); err != nil {
		writeError(w, 500, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) clearEvalResults(w http.ResponseWriter, r *http.Request) {
	if err := s.store.ClearEvalResults(r.Context(), r.URL.Query().Get("model")); err != nil {
		writeError(w, 500, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// runEvals has each candidate answer the cases, has the judge grade the answers, and streams NDJSON events: start, result, skip, done or error.
func (s *Server) runEvals(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Models  []evalModel `json:"models"`
		Judge   evalModel   `json:"judge"`
		CaseIDs []int64     `json:"caseIds"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, 400, err)
		return
	}
	if err := checkEvalModels(body.Models, body.Judge, installer.Installed(s.cfg.ModelsDir, s.reg.Host())); err != nil {
		status := 400
		if errors.Is(err, installer.ErrNotInstalled) {
			status = 404
		}
		writeError(w, status, err)
		return
	}
	all, err := s.store.EvalCases(r.Context())
	if err != nil {
		writeError(w, 500, err)
		return
	}
	cases := all
	if len(body.CaseIDs) > 0 {
		cases = slices.DeleteFunc(slices.Clone(all), func(c store.EvalCase) bool { return !slices.Contains(body.CaseIDs, c.ID) })
	}
	if len(cases) == 0 {
		writeError(w, 400, errors.New("add a test question first"))
		return
	}

	ctx := r.Context()
	send := ndjson(w)
	judge := ollamaName(body.Judge.Model, body.Judge.Tag)
	type answered struct {
		c   store.EvalCase
		res store.EvalResult
	}
	for _, m := range body.Models {
		answers := make([]answered, 0, len(cases))
		for _, c := range cases {
			if err := send(evalEvent{Type: "start", CaseID: c.ID, Model: m.key(), Phase: "answer"}); err != nil {
				return
			}
			var out strings.Builder
			st, err := s.ollama.Generate(ctx, ollama.Request{
				Model:   ollamaName(m.Model, m.Tag),
				Prompt:  c.Question,
				Options: map[string]any{"temperature": 0, "num_predict": evalAnswerTokens},
			}, func(ch ollama.Chunk) error {
				out.WriteString(ch.Response)
				return nil
			})
			if ctx.Err() != nil {
				return
			}
			if err != nil {
				_ = send(evalEvent{Type: "skip", CaseID: c.ID, Model: m.key(), Error: err.Error()})
				continue
			}
			answers = append(answers, answered{c, store.EvalResult{CaseID: c.ID, Model: m.key(), Answer: strings.TrimSpace(out.String()), Judge: judge, AnswerMs: st.TotalMs}})
		}
		for _, a := range answers {
			c, res := a.c, a.res
			if err := send(evalEvent{Type: "start", CaseID: c.ID, Model: m.key(), Phase: "judge"}); err != nil {
				return
			}
			if err := s.judge(ctx, judge, c, &res); err != nil {
				if ctx.Err() != nil {
					return
				}
				_ = send(evalEvent{Type: "skip", CaseID: c.ID, Model: m.key(), Error: err.Error()})
				continue
			}
			if err := s.store.SaveEvalResult(ctx, &res); err != nil {
				_ = send(evalEvent{Type: "error", Error: err.Error()})
				return
			}
			if err := send(evalEvent{Type: "result", Result: &res}); err != nil {
				return
			}
		}
	}
	_ = send(evalEvent{Type: "done"})
}

func (s *Server) judge(ctx context.Context, judge string, c store.EvalCase, res *store.EvalResult) error {
	if res.Answer == "" {
		res.Score, res.Reason = 1, "The model returned an empty answer."
		return nil
	}
	var out strings.Builder
	st, err := s.ollama.Generate(ctx, ollama.Request{
		Model:   judge,
		Prompt:  fmt.Sprintf(judgePrompt, c.Question, c.Expected, res.Answer),
		Format:  verdictFormat,
		Options: map[string]any{"temperature": 0, "num_ctx": 8192},
	}, func(ch ollama.Chunk) error {
		out.WriteString(ch.Response)
		return nil
	})
	if err != nil {
		return fmt.Errorf("judge: %w", err)
	}
	if st.DoneReason == "length" {
		return errors.New("the judge stopped before finishing its verdict")
	}
	res.Score, res.Reason, err = parseVerdict(out.String())
	return err
}

func parseVerdict(raw string) (int, string, error) {
	var v struct {
		Score  float64 `json:"score"`
		Reason string  `json:"reason"`
	}
	if err := json.Unmarshal([]byte(raw), &v); err != nil {
		return 0, "", fmt.Errorf("the judge did not return a valid verdict: %w", err)
	}
	if v.Score < 1 || v.Score > 10 {
		return 0, "", fmt.Errorf("the judge gave a score outside 1-10: %v", v.Score)
	}
	return int(v.Score + 0.5), strings.TrimSpace(v.Reason), nil
}

func cleanEvalCase(c *store.EvalCase) error {
	c.Category, c.Question, c.Expected = strings.TrimSpace(c.Category), strings.TrimSpace(c.Question), strings.TrimSpace(c.Expected)
	if c.Category == "" {
		c.Category = "General"
	}
	switch {
	case c.Question == "":
		return errors.New("the question is empty")
	case c.Expected == "":
		return errors.New("the expected answer is empty")
	case len([]rune(c.Category)) > 60:
		return errors.New("the category is longer than 60 characters")
	case len([]rune(c.Question)) > evalMaxText, len([]rune(c.Expected)) > evalMaxText:
		return errors.New("the question and expected answer must each be under " + strconv.Itoa(evalMaxText) + " characters")
	}
	return nil
}

func checkEvalModels(models []evalModel, judge evalModel, installed []string) error {
	if len(models) == 0 {
		return errors.New("pick at least one model to test")
	}
	if len(models) > evalMaxModels {
		return fmt.Errorf("pick at most %d models", evalMaxModels)
	}
	seen := map[string]bool{}
	for _, m := range append([]evalModel{judge}, models...) {
		if !slices.Contains(installed, m.key()) {
			return fmt.Errorf("%w: %s", installer.ErrNotInstalled, m.key())
		}
	}
	for _, m := range models {
		if seen[m.key()] {
			return fmt.Errorf("%s is picked twice", m.key())
		}
		seen[m.key()] = true
	}
	return nil
}
