export const calculator = () => `<form class="calculator" data-calculator>
  <label>Tempo (BPM)<input name="bpm" type="number" min="1" max="300" step="1" value="120" required></label>
  <label>Beats per cue<input name="beats" type="number" min="0.01" step="any" value="4" required></label>
  <output aria-live="polite">2 seconds per cue</output>
</form>`
