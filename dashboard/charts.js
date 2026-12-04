export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Lightweight accessible horizontal bar chart rendered in clean SVG plus screen-reader table fallback.
 */
export function renderBarChart(title, items, options = {}) {
  const maxVal = options.maxVal ?? 100;
  const suffix = options.suffix ?? "%";
  const barHeight = 22;
  const rowGap = 14;
  const labelWidth = 185;
  const rightMargin = 128;
  const chartWidth = 600;
  const plotWidth = chartWidth - labelWidth - rightMargin;
  const height = Math.max(80, items.length * (barHeight + rowGap) + 12);

  const svgRows = items
    .map((item, idx) => {
      const y = 8 + idx * (barHeight + rowGap);
      const val = Math.max(0, Math.min(maxVal, Number(item.value) || 0));
      const w = maxVal > 0 ? Math.max(2, (val / maxVal) * plotWidth) : 2;
      const color =
        item.tone === "success"
          ? "var(--success)"
          : item.tone === "warning"
            ? "var(--warning)"
            : item.tone === "danger"
              ? "var(--danger)"
              : "var(--accent)";
      return `
        <g>
          <text x="${labelWidth - 10}" y="${y + 15}" text-anchor="end" fill="var(--text-muted)" font-size="12" font-weight="600">${escapeHtml(item.label)}</text>
          <rect x="${labelWidth}" y="${y}" width="${plotWidth}" height="${barHeight}" rx="5" fill="var(--surface-muted)" />
          <rect x="${labelWidth}" y="${y}" width="${w.toFixed(1)}" height="${barHeight}" rx="5" fill="${color}" />
          <text x="${labelWidth + plotWidth + 8}" y="${y + 15}" fill="var(--text)" font-size="12" font-weight="700">${escapeHtml(item.display ?? `${val.toFixed(1)}${suffix}`)}</text>
        </g>
      `;
    })
    .join("");

  const tableRows = items
    .map(
      (i) =>
        `<tr><td>${escapeHtml(i.label)}</td><td>${escapeHtml(i.display ?? `${Number(i.value).toFixed(1)}${suffix}`)}</td></tr>`,
    )
    .join("");

  return `
    <figure style="margin:0;">
      <figcaption class="sr-only">${escapeHtml(title)}</figcaption>
      <svg class="svg-chart" viewBox="0 0 ${chartWidth} ${height}" role="img" aria-label="${escapeHtml(title)}">
        ${svgRows}
      </svg>
      <details style="margin-top:8px;">
        <summary style="font-size:0.78rem; color:var(--text-soft); cursor:pointer;">Accessible data table: ${escapeHtml(title)}</summary>
        <div class="table-wrap" style="margin-top:6px;">
          <table><thead><tr><th>Series</th><th>Value</th></tr></thead><tbody>${tableRows}</tbody></table>
        </div>
      </details>
    </figure>
  `;
}

/**
 * Renders a 5x5 confusion matrix (Reference 0..4 vs Predicted 0..4) with tonal cell density.
 */
export function renderConfusionMatrix(title, matrix, denominatorLabel) {
  if (!Array.isArray(matrix) || matrix.length !== 5) {
    return `<div class="empty-box">Confusion matrix unavailable for ${escapeHtml(title)}</div>`;
  }
  const flatMax = Math.max(1, ...matrix.flat());
  let cells = `<div class="matrix-cell matrix-head">Ref \\ AI</div>`;
  for (let col = 0; col < 5; col++) {
    cells += `<div class="matrix-cell matrix-head">AI ${col}</div>`;
  }
  for (let row = 0; row < 5; row++) {
    cells += `<div class="matrix-cell matrix-head">Ref ${row}</div>`;
    for (let col = 0; col < 5; col++) {
      const count = Number(matrix[row]?.[col] ?? 0);
      const isDiag = row === col;
      const isSevere = Math.abs(row - col) >= 2 && count > 0;
      let style = "";
      if (count > 0) {
        const alpha = 0.14 + (count / flatMax) * 0.28;
        if (isDiag) style = `background:rgba(21,128,61,${alpha.toFixed(2)}); border-color:var(--success-border);`;
        else if (isSevere) style = `background:rgba(185,28,28,${(alpha + 0.08).toFixed(2)}); border-color:var(--danger-border); color:var(--danger);`;
        else style = `background:rgba(180,83,9,${alpha.toFixed(2)}); border-color:var(--warning-border);`;
      }
      cells += `<div class="matrix-cell" style="${style}" title="Reference ${row}, AI ${col}: ${count}">${count}</div>`;
    }
  }
  return `
    <div>
      <div style="font-size:0.84rem; font-weight:700; margin-bottom:4px;">${escapeHtml(title)} <span class="badge">${escapeHtml(denominatorLabel)}</span></div>
      <div class="matrix-grid" role="table" aria-label="${escapeHtml(title)}">${cells}</div>
    </div>
  `;
}

