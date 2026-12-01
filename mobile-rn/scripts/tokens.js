// Sinh src/theme/tokens.json từ fe/src/styles/tokens.css — nguồn màu duy nhất là web.
// Chạy: npm run tokens. Test __tests__/tokens-test.ts báo lỗi khi file sinh ra cũ hơn tokens.css.
const fs = require('node:fs');
const path = require('node:path');

const CSS_PATH = path.resolve(__dirname, '../../fe/src/styles/tokens.css');
const OUT_PATH = path.resolve(__dirname, '../src/theme/tokens.json');

function block(css, selector) {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`Không thấy khối "${selector}" trong tokens.css`);
  const open = css.indexOf('{', start);
  return css.slice(open + 1, css.indexOf('}', open));
}

function decls(body) {
  const out = {};
  for (const m of body.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    out[m[1]] = m[2].trim();
  }
  return out;
}

/** "#0f766e" → "15 118 110" để Tailwind ghép được độ mờ (`bg-success/40`). Không phải hex thì trả null. */
function hexChannels(value) {
  const m = /^#([0-9a-f]{6})$/i.exec(value);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

function buildTokens(css) {
  const light = decls(block(css, ':root,'));
  const dark = { ...light, ...decls(block(css, 'html.dark')) };
  const isColor = (v) => v.startsWith('#') || v.startsWith('rgb');

  const vars = { light: {}, dark: {} };
  const hex = { light: {}, dark: {} };
  for (const [mode, src] of [['light', light], ['dark', dark]]) {
    for (const [name, value] of Object.entries(src)) {
      if (!isColor(value)) continue;
      vars[mode][name] = hexChannels(value) ?? value;
      hex[mode][name.slice(2)] = value;
    }
  }

  // Tên lớp Tailwind lấy đúng từ `@theme inline` của web: --color-primary: var(--ui-primary) → `primary`.
  const colors = {};
  for (const [name, value] of Object.entries(decls(block(css, '@theme inline')))) {
    const ref = /^var\((--[\w-]+)\)$/.exec(value);
    if (!name.startsWith('--color-') || !ref || !(ref[1] in vars.light)) continue;
    colors[name.slice('--color-'.length)] = colorRef(ref[1], vars.light[ref[1]]);
  }
  // Màu bước / trạng thái: web dùng qua lớp riêng (stages.css), mobile đặt tên lớp giống biến.
  for (const name of Object.keys(vars.light)) {
    if (/^--(stage|status)-/.test(name)) colors[name.slice(2)] = colorRef(name, vars.light[name]);
  }
  return { colors, vars, hex };
}

function colorRef(varName, value) {
  return value.includes(' ') && !value.includes('(') ? `rgb(var(${varName}) / <alpha-value>)` : `var(${varName})`;
}

function render(css) {
  return JSON.stringify(buildTokens(css), null, 2) + '\n';
}

module.exports = { buildTokens, render, CSS_PATH, OUT_PATH };

if (require.main === module) {
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, render(fs.readFileSync(CSS_PATH, 'utf8')));
  console.log(`Đã ghi ${path.relative(process.cwd(), OUT_PATH)}`);
}
