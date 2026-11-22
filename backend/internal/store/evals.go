package store

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
)

type EvalCase struct {
	ID        int64     `json:"id"`
	Category  string    `json:"category"`
	Question  string    `json:"question"`
	Expected  string    `json:"expected"`
	CreatedAt time.Time `json:"createdAt"`
}

type EvalResult struct {
	CaseID    int64     `json:"caseId"`
	Model     string    `json:"model"`
	Answer    string    `json:"answer"`
	Score     int       `json:"score"`
	Reason    string    `json:"reason"`
	Judge     string    `json:"judge"`
	AnswerMs  float64   `json:"answerMs"`
	CreatedAt time.Time `json:"createdAt"`
}

func (s *Store) EvalCases(ctx context.Context) ([]EvalCase, error) {
	rows, err := s.pool.Query(ctx, `SELECT id, category, question, expected, created_at FROM eval_cases ORDER BY category, id`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (EvalCase, error) {
		var c EvalCase
		err := r.Scan(&c.ID, &c.Category, &c.Question, &c.Expected, &c.CreatedAt)
		return c, err
	})
}

func (s *Store) CreateEvalCase(ctx context.Context, c *EvalCase) error {
	return s.pool.QueryRow(ctx, `INSERT INTO eval_cases (category, question, expected) VALUES ($1,$2,$3) RETURNING id, created_at`,
		c.Category, c.Question, c.Expected).Scan(&c.ID, &c.CreatedAt)
}

// UpdateEvalCase saves a case and drops its results, since they were graded against the old text.
func (s *Store) UpdateEvalCase(ctx context.Context, c *EvalCase) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, `UPDATE eval_cases SET category=$2, question=$3, expected=$4 WHERE id=$1`, c.ID, c.Category, c.Question, c.Expected)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	if _, err := tx.Exec(ctx, `DELETE FROM eval_results WHERE case_id=$1`, c.ID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *Store) DeleteEvalCase(ctx context.Context, id int64) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM eval_cases WHERE id=$1`, id)
	return err
}

func (s *Store) EvalResults(ctx context.Context) ([]EvalResult, error) {
	rows, err := s.pool.Query(ctx, `SELECT case_id, model, answer, score, reason, judge, answer_ms, created_at FROM eval_results ORDER BY model, case_id`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (EvalResult, error) {
		var e EvalResult
		err := r.Scan(&e.CaseID, &e.Model, &e.Answer, &e.Score, &e.Reason, &e.Judge, &e.AnswerMs, &e.CreatedAt)
		return e, err
	})
}

// SaveEvalResult replaces the result of one model on one case.
func (s *Store) SaveEvalResult(ctx context.Context, e *EvalResult) error {
	return s.pool.QueryRow(ctx, `
		INSERT INTO eval_results (case_id, model, answer, score, reason, judge, answer_ms) VALUES ($1,$2,$3,$4,$5,$6,$7)
		ON CONFLICT (case_id, model) DO UPDATE SET answer=EXCLUDED.answer, score=EXCLUDED.score, reason=EXCLUDED.reason,
			judge=EXCLUDED.judge, answer_ms=EXCLUDED.answer_ms, created_at=now()
		RETURNING created_at`,
		e.CaseID, e.Model, e.Answer, e.Score, e.Reason, e.Judge, e.AnswerMs).Scan(&e.CreatedAt)
}

// ClearEvalResults deletes all results, or only one model's when model is not empty.
func (s *Store) ClearEvalResults(ctx context.Context, model string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM eval_results WHERE $1 = '' OR model = $1`, model)
	return err
}
