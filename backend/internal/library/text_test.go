package library

import "testing"

func TestPlainText(t *testing.T) {
	in := `<h2>Gemma&nbsp;3</h2><p>Runs on <strong>one GPU</strong>.<img src="x.png"></p>
<pre><code>ollama run gemma3</code></pre>
<ul><li>Vision</li><li>128K &amp; tools</li></ul>
<table><tr><th>Size</th><th>Score</th></tr><tr><td>4B</td><td>71</td></tr></table>`
	want := "Gemma 3\n\nRuns on one GPU.\n\n- Vision\n\n- 128K & tools\n\nSize | Score |\n\n4B | 71 |"
	if got := PlainText(in); got != want {
		t.Fatalf("got %q\nwant %q", got, want)
	}
}
