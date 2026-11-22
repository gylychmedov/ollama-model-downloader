package library

import (
	"html"
	"regexp"
	"strings"
)

var (
	reDropBlock = regexp.MustCompile(`(?is)<(pre|script|style|svg)\b.*?</(pre|script|style|svg)>`)
	reListItem  = regexp.MustCompile(`(?i)<li\b[^>]*>`)
	reBreak     = regexp.MustCompile(`(?i)<(br|hr)\b[^>]*>|</?(p|div|h[1-6]|ul|ol|li|tr|table|blockquote|details|summary)\b[^>]*>`)
	reCell      = regexp.MustCompile(`(?i)</t[dh]>`)
	reTag2      = regexp.MustCompile(`<[^>]+>`)
	reSpaces    = regexp.MustCompile(`[ \t\x{a0}]+`)
	reBlank     = regexp.MustCompile(`\n\s*\n+`)
)

// PlainText turns readme HTML into compact text for a language model, dropping code blocks and images.
func PlainText(s string) string {
	s = reDropBlock.ReplaceAllString(s, "\n")
	s = reListItem.ReplaceAllString(s, "\n- ")
	s = reCell.ReplaceAllString(s, " | ")
	s = reBreak.ReplaceAllString(s, "\n")
	s = html.UnescapeString(reTag2.ReplaceAllString(s, ""))
	s = reSpaces.ReplaceAllString(s, " ")
	lines := strings.Split(s, "\n")
	for i, l := range lines {
		lines[i] = strings.TrimSpace(l)
	}
	return strings.TrimSpace(reBlank.ReplaceAllString(strings.Join(lines, "\n"), "\n\n"))
}
