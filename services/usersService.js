/**
 * Pure helpers for /users (owner bot-user list + single DM).
 */

const PAGE_SIZE = 15;

/**
 * @param {string} rawArgs args after /users
 * @returns
 *   | { kind: 'list', page: number }
 *   | { kind: 'csv' }
 *   | { kind: 'msg', telegramId: number, text: string }
 *   | { kind: 'usage' }
 */
function parseUsersArgs(rawArgs) {
  const s = String(rawArgs || '').trim();
  if (!s) return { kind: 'list', page: 1 };

  const lower = s.toLowerCase();
  if (lower === 'csv' || lower === 'export') return { kind: 'csv' };

  // /users msg <id> <text...>
  const msg = s.match(/^msg(?:\s+|$)([\s\S]*)$/i);
  if (msg) {
    const rest = String(msg[1] || '').trim();
    const m = rest.match(/^(\d{5,15})\s+([\s\S]+)$/);
    if (!m) return { kind: 'usage' };
    const telegramId = Number(m[1]);
    const text = String(m[2] || '').trim();
    if (!Number.isFinite(telegramId) || !text || text.length > 4000) {
      return { kind: 'usage' };
    }
    return { kind: 'msg', telegramId, text };
  }

  // /users <page>
  if (/^\d{1,4}$/.test(s)) {
    const page = Math.max(1, parseInt(s, 10));
    return { kind: 'list', page };
  }

  return { kind: 'usage' };
}

function displayName(row) {
  if (row.username) return `@${String(row.username).replace(/^@/, '')}`;
  const parts = [row.first_name, row.last_name].filter(Boolean).join(' ').trim();
  return parts || '—';
}

function escapeRich(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Native Telegram rich-message HTML table (Bot API sendRichMessage).
 * @param {Array<{telegram_id:number, username?:string, first_name?:string, last_name?:string, links:number}>} rows
 * @param {number} offset 0-based index of first row on this page
 * @param {{ caption?: string }} [opts]
 */
function formatUsersRichHtml(rows, offset, opts = {}) {
  const caption = opts.caption ? `<caption>${escapeRich(opts.caption)}</caption>` : '';
  const head =
    '<tr>' +
    '<th align="left">#</th>' +
    '<th align="left">ID</th>' +
    '<th align="left">Name</th>' +
    '<th align="right">Links</th>' +
    '</tr>';
  const body = rows
    .map((row, i) => {
      const n = offset + i + 1;
      const name = displayName(row);
      return (
        '<tr>' +
        `<td align="left">${n}</td>` +
        `<td align="left"><code>${escapeRich(row.telegram_id)}</code></td>` +
        `<td align="left">${escapeRich(name)}</td>` +
        `<td align="right">${Number(row.links ?? 0)}</td>` +
        '</tr>'
      );
    })
    .join('');
  return `<table bordered striped compact>${caption}${head}${body}</table>`;
}

/** Legacy monospace table (tests / fallback only). */
function formatUsersTable(rows, offset) {
  const lines = [];
  lines.push('#  | ID            | Name             | Links');
  lines.push('---+---------------+------------------+------');
  rows.forEach((row, i) => {
    const n = String(offset + i + 1).padStart(2, ' ');
    const id = String(row.telegram_id).padEnd(13, ' ');
    let name = displayName(row);
    if (name.length > 16) name = `${name.slice(0, 15)}…`;
    name = name.padEnd(16, ' ');
    const links = String(row.links ?? 0).padStart(5, ' ');
    lines.push(`${n} | ${id} | ${name} | ${links}`);
  });
  return lines.join('\n');
}

function formatUsersCsv(rows) {
  const header = 'telegram_id,username,first_name,last_name,linked_accounts';
  const escape = (v) => {
    const s = v == null ? '' : String(v);
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const body = rows.map((r) =>
    [
      r.telegram_id,
      r.username || '',
      r.first_name || '',
      r.last_name || '',
      r.links ?? 0,
    ]
      .map(escape)
      .join(',')
  );
  return [header, ...body].join('\n') + '\n';
}

function totalPages(total, pageSize = PAGE_SIZE) {
  if (total <= 0) return 1;
  return Math.max(1, Math.ceil(total / pageSize));
}

module.exports = {
  PAGE_SIZE,
  parseUsersArgs,
  displayName,
  escapeRich,
  formatUsersRichHtml,
  formatUsersTable,
  formatUsersCsv,
  totalPages,
};
