import type { MarketListItem } from "@/services/marketsService";

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/** The printed A4 entrance poster. It is paper, so it stays light. */
export function buildMarketQrPosterHtml(
  market: MarketListItem,
  qrUrl: string,
  words: { lang: string; pageTitle: string; eyebrow: string; cta: string },
) {
  const marketName = escapeHtml(market.name);
  const marketSlug = escapeHtml(market.slug);
  const city = escapeHtml(market.city);
  const district = escapeHtml(market.district);
  const safeQrUrl = escapeHtml(qrUrl);
  const marketUrl = `/markets/${marketSlug}`;

  return `<!doctype html>
<html lang="${escapeHtml(words.lang)}">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(words.pageTitle)}</title>
    <style>
      @page { size: A4 portrait; margin: 14mm; }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        color: #111827;
        background: #f8fafc;
      }
      .poster {
        min-height: 269mm;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 24px;
        border: 3px solid #111827;
        border-radius: 18px;
        background: #ffffff;
        padding: 34px;
        text-align: center;
      }
      .eyebrow {
        font-size: 18px;
        font-weight: 700;
        color: #b45309;
      }
      h1 {
        margin: 0;
        font-size: 54px;
        line-height: 1.05;
        letter-spacing: 0;
      }
      .area {
        font-size: 22px;
        color: #4b5563;
      }
      .qr {
        width: 360px;
        height: 360px;
        border: 1px solid #e5e7eb;
        padding: 14px;
      }
      .cta {
        font-size: 30px;
        font-weight: 800;
      }
      .url {
        font-size: 18px;
        color: #4b5563;
        word-break: break-all;
      }
      @media print {
        body { background: #ffffff; }
      }
    </style>
  </head>
  <body>
    <main class="poster">
      <div class="eyebrow">${escapeHtml(words.eyebrow)}</div>
      <h1>${marketName}</h1>
      <div class="area">${city} · ${district}</div>
      <img class="qr" src="${safeQrUrl}" alt="${marketName} QR Code" />
      <div class="cta">${escapeHtml(words.cta)}</div>
      <div class="url">${marketUrl}</div>
    </main>
  </body>
</html>`;
}
