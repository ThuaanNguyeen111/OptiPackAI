import fs from 'node:fs';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildTokens, render, CSS_PATH, OUT_PATH } = require('../scripts/tokens.js');

describe('màu lấy từ web', () => {
  it('src/theme/tokens.json khớp fe/src/styles/tokens.css (lệch thì chạy npm run tokens)', () => {
    const tokens = fs.readFileSync(OUT_PATH, 'utf8').replace(/\r\n/g, '\n');
    expect(tokens).toBe(render(fs.readFileSync(CSS_PATH, 'utf8')));
  });

  it('đọc đúng sáng/tối, tên lớp theo @theme inline, hex thành kênh rgb', () => {
    const t = buildTokens(fs.readFileSync(CSS_PATH, 'utf8'));
    expect(t.vars.light['--ui-primary']).toBe('15 118 110');
    expect(t.vars.dark['--ui-primary']).toBe('20 184 166');
    // stage-pack chỉ khai ở :root → chế độ tối kế thừa.
    expect(t.vars.dark['--stage-pack']).toBe(t.vars.light['--stage-pack']);
    expect(t.colors.primary).toBe('rgb(var(--ui-primary) / <alpha-value>)');
    expect(t.colors.overlay).toBe('var(--ui-overlay)');
    expect(t.colors['stage-pick']).toBe('rgb(var(--stage-pick) / <alpha-value>)');
    expect(t.hex.dark['ui-surface']).toBe('#103138');
  });
});
