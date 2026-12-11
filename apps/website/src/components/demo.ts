export const demo = () => `<div class="demo-grid" data-demo>
  <div class="display-frame">
    <div class="display-viewport" data-viewport>
      <div class="wearable" data-canvas>
        <div class="wearable-head"><span><img src="/images/eye.png" width="42" height="30" alt=""> Oculyr Live</span><span data-mode-label>Manual</span></div>
        <div class="wearable-content"><p class="cue-neighbor" data-previous></p><p class="cue-main" data-cue>Take a breath.</p><p class="cue-neighbor" data-next>Find your rhythm.</p></div>
        <div class="wearable-foot"><span data-status>Ready</span><span data-count>1 / 4</span></div>
        <progress value="1" max="4" aria-label="Cue progress"></progress>
      </div>
    </div>
  </div>
  <div class="demo-controls">
    <label>Practice text<select data-sample><option value="song">First Light · song</option><option value="speech">Welcome · speech</option></select></label>
    <label><span id="demo-synchronization-label">Synchronization</span><select data-mode aria-labelledby="demo-synchronization-label"><option value="manual">Manual</option><option value="bpm">BPM</option><option value="time">Time</option></select></label>
    <div class="demo-fields" data-bpm-fields hidden><label>BPM<input data-bpm type="number" min="1" max="300" value="120"></label><label>Beats per cue<input data-beats type="number" min="0.25" step="0.25" max="16" value="4"></label></div>
    <label data-time-field hidden>Seconds per cue<input data-seconds type="number" min="1" max="600" step="0.1" value="4"></label>
    <label>Cue layout<select data-layout><option value="next">Current and next</option><option value="single">Current only</option><option value="context">Previous, current and next</option></select></label>
    <div class="button-row"><button type="button" class="button primary" data-play>Start playback</button><button type="button" class="button secondary" data-reset>Reset</button></div>
    <div class="gesture-buttons" aria-label="Simulated wearable input"><button type="button" data-back aria-label="Previous cue">←</button><button type="button" data-select>Simulate select</button><button type="button" data-forward aria-label="Next cue">→</button></div>
    <div data-controls class="demo-performance" hidden><strong>Performance controls</strong><p>Use the playback button to resume or restart.</p></div>
    <p class="micro">Use the arrow controls to review cues. Simulate Select opens performance controls and pauses playback, as it does in Live.</p>
    <p class="sr-only" role="status" data-announcement></p>
  </div>
</div>`

export const calculator = () => `<form class="calculator" data-calculator>
  <label>Tempo (BPM)<input name="bpm" type="number" min="1" max="300" step="1" value="120" required></label>
  <label>Beats per cue<input name="beats" type="number" min="0.01" step="any" value="4" required></label>
  <output aria-live="polite">2 seconds per cue</output>
</form>`
