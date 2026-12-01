const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Escapa caracteres especiales HTML para mostrar cualquier entrada como texto plano.
 */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

const FORBIDDEN_TAGS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'applet',
  'base',
  'link',
]);

const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href']);

function isUnsafeUrl(value: string): boolean {
  const normalized = Array.from(value)
    .filter((ch) => ch.charCodeAt(0) > 32)
    .join('')
    .toLowerCase();
  return (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('data:text/html')
  );
}

/**
 * Sanitiza un documento HTML externo antes de imprimirlo en un iframe aislado.
 */
export function sanitizePrintHtml(rawHtml: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');

  const elements = Array.from(doc.querySelectorAll('*'));
  for (const el of elements) {
    const tag = el.tagName.toLowerCase();
    if (
      FORBIDDEN_TAGS.has(tag) ||
      (tag === 'meta' && el.getAttribute('http-equiv')?.toLowerCase() === 'refresh')
    ) {
      el.remove();
      continue;
    }

    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (URL_ATTRS.has(name) && isUnsafeUrl(attr.value)) {
        el.removeAttribute(attr.name);
      }
    }
  }

  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
}

/**
 * Imprime contenido HTML mediante un iframe oculto con sandbox (sin `document.write`
 * y sin ejecución de scripts).
 */
export function printHtmlSafely(rawHtml: string): void {
  const safeHtml = sanitizePrintHtml(rawHtml);

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.setAttribute('sandbox', 'allow-modals allow-same-origin');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    iframe.remove();
  };

  iframe.addEventListener('load', () => {
    const win = iframe.contentWindow;
    if (!win) {
      cleanup();
      return;
    }
    win.addEventListener('afterprint', cleanup, { once: true });
    win.focus();
    win.print();
    window.setTimeout(cleanup, 60_000);
  });

  iframe.srcdoc = safeHtml;
  document.body.appendChild(iframe);
}
