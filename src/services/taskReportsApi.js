import { pktNowWall } from '../utils/appTime';
import { apiClient } from '../utils/apiClient';

const pad2 = n => String(n).padStart(2, '0');

export const toDateString = date =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

export const formatDeadline = (dueDate, dueTime) => {
  if (!dueDate) return 'No deadline';
  const datePart = String(dueDate).slice(0, 10);
  if (!dueTime) return `${datePart} (All day)`;
  const [h, m] = String(dueTime).split(':').map(Number);
  if (!Number.isFinite(h)) return `${datePart} ${dueTime}`;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 || 12;
  return `${datePart}, ${hour12}:${pad2(m || 0)} ${suffix}`;
};

const escapeHtml = value =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const fetchUserGroups = () => apiClient('/Task/groups');

export const fetchPersonalReport = ({ startDate, endDate, status }) => {
  const params = new URLSearchParams({
    startDate: toDateString(startDate),
    endDate: toDateString(endDate),
  });
  if (status && status !== 'All') {
    params.append('status', status);
  }
  return apiClient(`/Task/reports/personal?${params.toString()}`);
};

export const fetchGroupReport = ({ groupId, startDate, endDate, status }) => {
  const params = new URLSearchParams({
    startDate: toDateString(startDate),
    endDate: toDateString(endDate),
  });
  if (status && status !== 'All') {
    params.append('status', status);
  }
  return apiClient(
    `/Task/reports/group/${encodeURIComponent(groupId)}?${params.toString()}`,
  );
};

export const buildReportHtml = report => {
  const title = report.title || 'Task Report';
  const isGroup = report.reportType === 'Group';
  const summary = report.summary || {};
  const tasks = Array.isArray(report.tasks) ? report.tasks : [];
  const generatedAt = report.generatedAt
    ? String(report.generatedAt).replace('T', ' ').slice(0, 16)
    : toDateString(pktNowWall());

  const rowsHtml = tasks
    .map((t, index) => {
      const status = String(t.status || 'Pending');
      const statusKey = status.toLowerCase();
      const badgeClass =
        statusKey === 'done' || statusKey === 'completed'
          ? 'badge-done'
          : statusKey === 'expired'
          ? 'badge-expired'
          : statusKey === 'cancelled'
          ? 'badge-cancelled'
          : statusKey === 'snoozed'
          ? 'badge-snoozed'
          : 'badge-pending';

      return `
        <tr>
          <td class="col-num">${index + 1}</td>
          <td class="col-title">${escapeHtml(t.title || 'Untitled Task')}</td>
          <td class="col-status"><span class="badge ${badgeClass}">${escapeHtml(status)}</span></td>
          <td class="col-assignee">${escapeHtml(t.assignee || 'Unassigned')}</td>
          <td class="col-deadline">${escapeHtml(formatDeadline(t.dueDate, t.dueTime))}</td>
        </tr>
      `;
    })
    .join('');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4; margin: 18mm 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #111827;
      margin: 0;
      padding: 16px;
      font-size: 12px;
      line-height: 1.45;
    }
    .header {
      border-bottom: 2px solid #2563EB;
      padding-bottom: 12px;
      margin-bottom: 16px;
    }
    .app-name {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.8px;
      color: #2563EB;
      font-weight: 700;
      margin-bottom: 4px;
    }
    h1 { font-size: 22px; margin: 0 0 6px 0; color: #0F172A; }
    .meta { font-size: 12px; color: #4B5563; margin: 2px 0; }
    .summary {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 16px;
    }
    .card {
      flex: 1;
      min-width: 78px;
      background: #F3F4F6;
      border-radius: 8px;
      padding: 8px 10px;
      text-align: center;
    }
    .card .val { font-size: 18px; font-weight: 700; color: #111827; }
    .card .lbl { font-size: 10px; color: #6B7280; text-transform: uppercase; }
    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: 11px;
    }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; }
    th {
      background: #1E40AF;
      color: #FFFFFF;
      text-align: left;
      padding: 8px 6px;
      font-weight: 600;
    }
    td {
      border-bottom: 1px solid #E5E7EB;
      padding: 7px 6px;
      vertical-align: top;
      word-break: normal;
      overflow-wrap: break-word;
    }
    tbody tr:nth-child(even) { background: #F9FAFB; }
    .col-num { width: 6%; text-align: center; }
    .col-title { width: 30%; font-weight: 600; }
    .col-status { width: 15%; white-space: nowrap; }
    .col-assignee { width: 25%; }
    .col-deadline { width: 24%; }
    .badge {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 10px;
      font-size: 10px;
      font-weight: 700;
    }
    .badge-done { background: #D1FAE5; color: #065F46; }
    .badge-pending { background: #DBEAFE; color: #1E40AF; }
    .badge-snoozed { background: #FEF3C7; color: #92400E; }
    .badge-cancelled { background: #E5E7EB; color: #374151; }
    .badge-expired { background: #FEE2E2; color: #991B1B; }
    .footer {
      margin-top: 18px;
      padding-top: 8px;
      border-top: 1px solid #E5E7EB;
      font-size: 10px;
      color: #6B7280;
      text-align: center;
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="app-name">Time-Based To-Do List Management System</div>
    <h1>${escapeHtml(title)}</h1>
    ${isGroup && report.groupName ? `<div class="meta"><strong>Group:</strong> ${escapeHtml(report.groupName)}</div>` : ''}
    <div class="meta"><strong>Date Range:</strong> ${escapeHtml(String(report.startDate).slice(0, 10))} to ${escapeHtml(String(report.endDate).slice(0, 10))}</div>
    <div class="meta"><strong>Status Filter:</strong> ${escapeHtml(report.statusFilter || 'All')} &nbsp;|&nbsp; <strong>Generated:</strong> ${escapeHtml(generatedAt)}</div>
  </div>

  <div class="summary">
    <div class="card"><div class="val">${summary.total ?? tasks.length}</div><div class="lbl">Total</div></div>
    <div class="card"><div class="val" style="color:#059669">${summary.completed ?? 0}</div><div class="lbl">Completed</div></div>
    <div class="card"><div class="val" style="color:#2563EB">${summary.pending ?? 0}</div><div class="lbl">Pending</div></div>
    <div class="card"><div class="val" style="color:#D97706">${summary.snoozed ?? 0}</div><div class="lbl">Snoozed</div></div>
    <div class="card"><div class="val" style="color:#6B7280">${summary.cancelled ?? 0}</div><div class="lbl">Cancelled</div></div>
    <div class="card"><div class="val" style="color:#DC2626">${summary.expired ?? 0}</div><div class="lbl">Expired</div></div>
  </div>

  <table>
    <thead>
      <tr>
        <th class="col-num">No.</th>
        <th class="col-title">Task Title</th>
        <th class="col-status">Status</th>
        <th class="col-assignee">Assignee</th>
        <th class="col-deadline">Deadline</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <div class="footer">
    Generated by Time-Based To-Do List Management System &bull; ${escapeHtml(generatedAt)}
  </div>
</body>
</html>`;
};

// ============================================================
// PURE-JS REAL PDF 1.4 GENERATOR (A4, multi-page, selectable text)
// Zero extra native dependencies required.
// ============================================================
const pdfEscape = value =>
  String(value ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');

const wrapText = (text, maxChars) => {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return [''];
  const words = clean.split(' ');
  const lines = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
};

export const buildReportPdfString = report => {
  const pageW = 595.28; // A4 width in pt
  const pageH = 841.89; // A4 height in pt
  const marginX = 36;
  const contentW = pageW - marginX * 2;
  const footerY = 30;

  const title = report.title || 'Task Report';
  const isGroup = report.reportType === 'Group';
  const summary = report.summary || {};
  const tasks = Array.isArray(report.tasks) ? report.tasks : [];
  const generatedAt = report.generatedAt
    ? String(report.generatedAt).replace('T', ' ').slice(0, 16)
    : toDateString(pktNowWall());
  const dateRange = `${String(report.startDate).slice(0, 10)} to ${String(
    report.endDate,
  ).slice(0, 10)}`;

  // Column x positions & widths (sum = 523.28)
  const cols = [
    { key: 'num', label: 'No.', x: marginX, w: 30, maxChars: 4 },
    { key: 'title', label: 'Task Title', x: marginX + 30, w: 175, maxChars: 30 },
    { key: 'status', label: 'Status', x: marginX + 205, w: 68, maxChars: 11 },
    { key: 'assignee', label: 'Assignee', x: marginX + 273, w: 120, maxChars: 20 },
    { key: 'deadline', label: 'Deadline', x: marginX + 393, w: 130, maxChars: 22 },
  ];

  const pages = [];
  let cmds = [];
  let y = pageH - 42;

  const pushRect = (x, rectY, w, h, r, g, b) => {
    cmds.push(`${r} ${g} ${b} rg ${x.toFixed(2)} ${rectY.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  };

  const pushLine = (x1, y1, x2, y2, r, g, b, lw = 0.5) => {
    cmds.push(
      `${lw} w ${r} ${g} ${b} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`,
    );
  };

  const pushText = (text, x, textY, font, size, r = 0.07, g = 0.09, b = 0.15) => {
    cmds.push(
      `BT /${font} ${size} Tf ${r} ${g} ${b} rg ${x.toFixed(2)} ${textY.toFixed(2)} Td (${pdfEscape(text)}) Tj ET`,
    );
  };

  const drawTableHeader = () => {
    pushRect(marginX, y - 20, contentW, 20, 0.118, 0.251, 0.686); // #1E40AF
    for (const col of cols) {
      pushText(col.label, col.x + 5, y - 14, 'F2', 9, 1, 1, 1);
    }
    y -= 20;
  };

  const startNewPage = () => {
    if (cmds.length > 0) pages.push(cmds);
    cmds = [];
    y = pageH - 42;
    drawTableHeader();
  };

  // --- First Page Header ---
  pushText('TIME-BASED TO-DO LIST MANAGEMENT SYSTEM', marginX, y, 'F2', 9, 0.145, 0.388, 0.922);
  y -= 22;
  pushText(title, marginX, y, 'F2', 18, 0.059, 0.09, 0.165);
  y -= 16;

  if (isGroup && report.groupName) {
    pushText(`Group: ${report.groupName}`, marginX, y, 'F1', 10, 0.294, 0.333, 0.388);
    y -= 13;
  }
  pushText(`Date Range: ${dateRange}`, marginX, y, 'F1', 10, 0.294, 0.333, 0.388);
  y -= 13;
  pushText(
    `Status Filter: ${report.statusFilter || 'All'}   |   Generated: ${generatedAt}`,
    marginX,
    y,
    'F1',
    10,
    0.294,
    0.333,
    0.388,
  );
  y -= 10;
  pushLine(marginX, y, marginX + contentW, y, 0.145, 0.388, 0.922, 1.5);
  y -= 18;

  // --- Summary Boxes ---
  const boxItems = [
    { label: 'TOTAL', value: summary.total ?? tasks.length, r: 0.07, g: 0.09, b: 0.15 },
    { label: 'COMPLETED', value: summary.completed ?? 0, r: 0.02, g: 0.59, b: 0.41 },
    { label: 'PENDING', value: summary.pending ?? 0, r: 0.15, g: 0.39, b: 0.92 },
    { label: 'SNOOZED', value: summary.snoozed ?? 0, r: 0.85, g: 0.47, b: 0.02 },
    { label: 'CANCELLED', value: summary.cancelled ?? 0, r: 0.42, g: 0.45, b: 0.5 },
    { label: 'EXPIRED', value: summary.expired ?? 0, r: 0.86, g: 0.15, b: 0.15 },
  ];
  const gap = 6;
  const boxW = (contentW - gap * (boxItems.length - 1)) / boxItems.length;
  const boxH = 38;
  boxItems.forEach((item, idx) => {
    const bx = marginX + idx * (boxW + gap);
    pushRect(bx, y - boxH, boxW, boxH, 0.953, 0.957, 0.965);
    pushText(String(item.value), bx + 10, y - 18, 'F2', 14, item.r, item.g, item.b);
    pushText(item.label, bx + 10, y - 31, 'F1', 7, 0.42, 0.45, 0.5);
  });
  y -= boxH + 16;

  // --- Task Table ---
  drawTableHeader();

  tasks.forEach((t, idx) => {
    const titleLines = wrapText(t.title || 'Untitled Task', cols[1].maxChars);
    const statusText = String(t.status || 'Pending');
    const assigneeLines = wrapText(t.assignee || 'Unassigned', cols[3].maxChars);
    const deadlineLines = wrapText(
      formatDeadline(t.dueDate, t.dueTime),
      cols[4].maxChars,
    );

    const maxLines = Math.max(
      1,
      titleLines.length,
      assigneeLines.length,
      deadlineLines.length,
    );
    const lineH = 12;
    const rowH = Math.max(22, maxLines * lineH + 10);

    if (y - rowH < footerY + 20) {
      startNewPage();
    }

    if (idx % 2 === 1) {
      pushRect(marginX, y - rowH, contentW, rowH, 0.976, 0.98, 0.984);
    }

    const baseY = y - 13;
    pushText(String(idx + 1), cols[0].x + 6, baseY, 'F1', 8.5, 0.25, 0.28, 0.34);

    titleLines.forEach((line, i) => {
      pushText(line, cols[1].x + 5, baseY - i * lineH, 'F2', 8.5, 0.07, 0.09, 0.15);
    });

    const sk = statusText.toLowerCase();
    const sr = sk === 'expired' ? 0.6 : sk === 'done' || sk === 'completed' ? 0.02 : sk === 'snoozed' ? 0.57 : sk === 'cancelled' ? 0.22 : 0.12;
    const sg = sk === 'expired' ? 0.11 : sk === 'done' || sk === 'completed' ? 0.37 : sk === 'snoozed' ? 0.25 : sk === 'cancelled' ? 0.25 : 0.25;
    const sb = sk === 'expired' ? 0.11 : sk === 'done' || sk === 'completed' ? 0.27 : sk === 'snoozed' ? 0.05 : sk === 'cancelled' ? 0.32 : 0.69;
    pushText(statusText, cols[2].x + 5, baseY, 'F2', 8.5, sr, sg, sb);

    assigneeLines.forEach((line, i) => {
      pushText(line, cols[3].x + 5, baseY - i * lineH, 'F1', 8.5, 0.18, 0.21, 0.27);
    });

    deadlineLines.forEach((line, i) => {
      pushText(line, cols[4].x + 5, baseY - i * lineH, 'F1', 8.5, 0.18, 0.21, 0.27);
    });

    y -= rowH;
    pushLine(marginX, y, marginX + contentW, y, 0.9, 0.91, 0.92, 0.5);
  });

  if (cmds.length > 0) pages.push(cmds);

  // Add footer with page numbers on every page
  const totalPages = pages.length;
  pages.forEach((pageCmds, i) => {
    pageCmds.push(
      `0.5 w 0.9 0.91 0.92 RG ${marginX} ${footerY + 12} m ${marginX + contentW} ${footerY + 12} l S`,
    );
    const footerText = `Generated by Time-Based To-Do List Management System   |   Page ${i + 1} of ${totalPages}`;
    pageCmds.push(
      `BT /F1 8 Tf 0.42 0.45 0.5 rg ${marginX} ${footerY} Td (${pdfEscape(footerText)}) Tj ET`,
    );
  });

  // Assemble PDF objects
  const objects = [];
  const addObj = body => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObj(''); // placeholder 1
  const pagesId = addObj('');   // placeholder 2
  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');

  const pageIds = [];
  for (const pageCmds of pages) {
    const stream = pageCmds.join('\n');
    const contentId = addObj(
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((obj, idx) => {
    offsets.push(pdf.length);
    pdf += `${idx + 1} 0 obj\n${obj}\nendobj\n`;
  });

  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  return pdf;
};
