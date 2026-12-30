// Number boxes that accept 1000000 or 1,000,000 and always say what is wrong.
export function numberField(input, { name, min, max, whole = true, onChange }) {
  const note = document.createElement('small');
  note.className = 'note'; note.id = input.id + '-note'; note.hidden = true;
  input.after(note); input.setAttribute('aria-describedby', note.id);
  const show = n => n.toLocaleString('en-US', { maximumFractionDigits: 6 });

  function read() {
    const text = input.value.replace(/[,\s]/g, '');
    if (!text) return { error: `${name}: type a number.` };
    if (!(whole ? /^\d+$/ : /^\d*\.?\d+$/).test(text)) return { error: `${name}: use ${whole ? 'a whole number' : 'a number'}.` };
    const value = Number(text);
    if (value < min || value > max) return { error: `${name}: ${show(min)} to ${show(max)}.` };
    return { value };
  }
  function check() {
    const { value, error } = read();
    note.textContent = error || ''; note.hidden = !error;
    input.setAttribute('aria-invalid', !!error);
    onChange?.(value ?? null);
  }
  input.addEventListener('input', check);
  input.addEventListener('focus', () => input.select());
  input.addEventListener('blur', () => { const { value } = read(); if (value !== undefined) input.value = show(value); });
  input.addEventListener('keydown', e => {
    const by = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const step = (whole ? 1 : .01) * (e.shiftKey ? 10 : 1), now = Number(input.value.replace(/[,\s]/g, '')) || 0;
    input.value = String(+Math.min(max, Math.max(min, now + by * step)).toFixed(6)); check();
  });
  return {
    get() { const { value, error } = read(); check(); if (error) { input.focus(); throw new Error(error); } return value; },
    set(v) { input.value = show(v); check(); },
    peek: () => read().value ?? null,
  };
}
