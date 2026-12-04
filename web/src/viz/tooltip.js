// One shared tooltip. Content is built with textContent only (labels come from the data).
const tip = () => document.getElementById("tooltip");

function div(cls, text) {
  const d = document.createElement("div");
  d.className = cls;
  if (text != null) d.textContent = text;
  return d;
}

// spec = { title, value, rows: [[label, value], ...] }
export function showTip(x, y, spec) {
  const el = tip();
  if (!el) return;
  el.replaceChildren();
  if (spec.title) el.append(div("t-title", spec.title));
  if (spec.value) el.append(div("t-value", spec.value));
  for (const [k, v] of spec.rows || []) {
    const r = div("t-row");
    const a = document.createElement("span"); a.textContent = k;
    const b = document.createElement("b"); b.textContent = v;
    r.append(a, b);
    el.append(r);
  }
  el.hidden = false;
  const pad = 14, w = el.offsetWidth, h = el.offsetHeight;
  let left = x + pad, top = y + pad;
  if (left + w > window.innerWidth - 8) left = x - w - pad;
  if (top + h > window.innerHeight - 8) top = y - h - pad;
  el.style.left = `${Math.max(8, left)}px`;
  el.style.top = `${Math.max(8, top)}px`;
}

export function hideTip() { const el = tip(); if (el) el.hidden = true; }
