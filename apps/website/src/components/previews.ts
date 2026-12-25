// Static, local sample UI: no live account, embedded app, writing or pairing calls.
export function studioPreview() {
  return `<div class="app-preview studio-preview" role="img" aria-label="Sample Studio library preview: Rehearsals and Speeches folders, First Light and Opening notes texts">
    <div aria-hidden="true"><div class="preview-top"><span>Oculyr <b>Studio</b></span><span class="preview-tag">Your workspace</span></div>
    <div class="preview-body"><div class="preview-breadcrumb">Text library</div><div class="preview-heading">A home for your words.</div>
    <div class="preview-search">Search this folder…</div><div class="preview-library">
    <div class="preview-item"><span class="preview-folder">▱</span><strong>Rehearsals</strong><small>2 folders · 3 texts</small></div>
    <div class="preview-item"><span class="preview-folder">▱</span><strong>Speeches</strong><small>1 folder · 2 texts</small></div>
    <div class="preview-item"><span class="preview-note">♪</span><strong>First Light</strong><small>Song · 120 BPM</small></div>
    <div class="preview-item"><span class="preview-note">≡</span><strong>Opening notes</strong><small>Speech · Manual</small></div>
    </div></div><div class="preview-bottom">Write. Organize. Save your next performance.</div></div>
  </div>`
}

export function livePreview() {
  return `<div class="app-preview live-preview" role="img" aria-label="Sample Live performance preview: First Light, Manual mode, cue two of four, Find your rhythm">
    <div aria-hidden="true"><div class="preview-top"><span>Oculyr <b>Live</b></span><span class="preview-tag">Tools ···</span></div>
    <div class="preview-performance"><span class="preview-song">First Light · Manual</span><p class="preview-neighbor">Take a breath.</p><p class="preview-cue">Find your<br>rhythm.</p><p class="preview-neighbor">Let the moment carry you.</p></div>
    <div class="preview-bottom"><span>2 / 4</span><span>Paused</span></div><div class="preview-progress"><span></span></div></div>
  </div>`
}
