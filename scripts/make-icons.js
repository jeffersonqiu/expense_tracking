// App icon directions, drawn as SVG and rendered with Chromium (Playwright).
// Usage: node scripts/make-icons.js <outdir>
const { chromium } = require("playwright");
const fs = require("fs");
const out = process.argv[2];
// Each glyph is drawn on a 1024 canvas. "pad" = content kept inside the central 80% (maskable safe zone).
const D = {
  receipt: {
    bg: `<rect width="1024" height="1024" fill="#0B2545"/>`,
    // Receipt with a torn edge: wider teeth so the edge still reads at 60pt.
    glyph: `<g transform="translate(512 500) scale(1.18) translate(-512 -516)">
            <path d="M336 236h352a32 32 0 0 1 32 32v536l-64-40-64 40-64-40-64 40-64-40-64 40V268a32 32 0 0 1 32-32z" fill="#fff"/>
            <rect x="392" y="348" width="240" height="44" rx="22" fill="#0B2545"/>
            <rect x="392" y="448" width="240" height="44" rx="22" fill="#0B2545" opacity=".28"/>
            <rect x="392" y="548" width="160" height="44" rx="22" fill="#0B2545" opacity=".28"/></g>`,
  },
  bars: {
    bg: `<rect width="1024" height="1024" fill="#FFFFFF"/>`,
    glyph: `<rect x="272" y="512" width="120" height="256" rx="60" fill="#0A84FF" opacity=".35"/>
            <rect x="452" y="352" width="120" height="416" rx="60" fill="#0A84FF" opacity=".6"/>
            <rect x="632" y="256" width="120" height="512" rx="60" fill="#0A84FF"/>`,
  },
  ring: {
    bg: `<rect width="1024" height="1024" fill="#0A84FF"/>`,
    glyph: `<circle cx="512" cy="512" r="236" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="104"/>
            <circle cx="512" cy="512" r="236" fill="none" stroke="#fff" stroke-width="104" stroke-linecap="round"
              stroke-dasharray="${2 * Math.PI * 236 * 0.68} 9999" transform="rotate(-90 512 512)"/>`,
  },
};
const svg = (d, scale = 1) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${d.bg}<g transform="translate(512 512) scale(${scale}) translate(-512 -512)">${d.glyph}</g></svg>`;
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  const shot = async (s, size, file) => {
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<html><body style="margin:0">${s.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body></html>`);
    await p.screenshot({ path: `${out}/${file}`, omitBackground: false });
  };
  for (const [name, d] of Object.entries(D)) {
    fs.writeFileSync(`${out}/${name}.svg`, svg(d));
    for (const size of [180, 192, 512]) await shot(svg(d), size, `${name}-${size}.png`);
    await shot(svg(d, 0.72), 512, `${name}-maskable-512.png`);   // glyph inside the 80% safe circle
    await shot(svg(d, 1.1), 32, `${name}-32.png`);               // favicon: glyph a touch larger
  }
  await b.close();
})();
