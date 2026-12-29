type Child = Node | string | null | undefined | false;

/** Small element builder: `on*` functions become listeners, everything else an attribute. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number | boolean | null | undefined | ((e: never) => void)> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'function') el.addEventListener(k.slice(2), v as unknown as EventListener);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v !== null && v !== undefined) el.setAttribute(k, String(v));
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

/** An inline SVG icon from markup we wrote ourselves. */
export function svg(viewBox: string, inner: string, cls = 'icon'): SVGSVGElement {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="${cls}" viewBox="${viewBox}" aria-hidden="true" focusable="false">${inner}</svg>`;
  return t.content.firstChild as SVGSVGElement;
}

/** Writes to the DOM only when the value differs from the last one written here. */
export class Bound {
  private text: string | null = null;
  private transform: string | null = null;
  private cls: string | null = null;
  constructor(readonly el: HTMLElement | SVGElement) {}
  setText(v: string): void {
    if (v !== this.text) this.el.textContent = this.text = v;
  }
  setTransform(v: string): void {
    if (v !== this.transform) this.el.style.transform = this.transform = v;
  }
  setClass(v: string): void {
    if (v !== this.cls) this.el.setAttribute('class', (this.cls = v));
  }
}

/** Text with key caps in it: "Hold [A] for the whole pull". */
export function keyText(text: string): DocumentFragment {
  const f = document.createDocumentFragment();
  text.split(/\[([^\]]+)\]/).forEach((part, i) => {
    if (part) f.append(i % 2 ? h('kbd', {}, part) : part);
  });
  return f;
}

/** 31.42, or 1:04.08 past the minute. */
export function clock(seconds: number): string {
  const cs = Math.max(0, Math.floor(seconds * 100 + 1e-6));
  const m = Math.floor(cs / 6000);
  const s = Math.floor(cs / 100) % 60;
  const c = String(cs % 100).padStart(2, '0');
  return m ? `${m}:${String(s).padStart(2, '0')}.${c}` : `${s}.${c}`;
}

export function ordinal(n: number): string {
  return n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');
}
