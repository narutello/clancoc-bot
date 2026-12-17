/**
 * /users — owner-only list of bot users (native Telegram table) + DM one user.
 *
 * /users              → page 1
 * /users 2            → page 2
 * /users csv          → CSV document
 * /users msg ID text  → preview + confirm → send to that user
 */
const config = require('../config');
const { query } = require('../database');
const { withTelegramRetry } = require('../utils/telegramSafe');
const { tgLog } = require('../utils/telegramLogger');
const { escapeHtml } = require('../utils/helpers');
const {
  PAGE_SIZE,
  parseUsersArgs,
  formatUsersRichHtml,
  formatUsersCsv,
  totalPages,
} = require('../services/usersService');

/** @type {Map<number, { telegramId: number, text: string, createdAt: number }>} */
const pendingDm = new Map();
const PENDING_TTL_MS = 10 * 60 * 1000;

function isOwner(userId) {
  return userId != null && Number(userId) === Number(config.ownerTelegramId);
}

function purgeExpired() {
  const now = Date.now();
  for (const [id, row] of pendingDm.entries()) {
    if (now - row.createdAt > PENDING_TTL_MS) pendingDm.delete(id);
  }
}

async function countUsers() {
  const res = await query('SELECT COUNT(*)::int AS c FROM telegram_users');
  return Number(res.rows?.[0]?.c || 0);
}

async function fetchPage(page) {
  const total = await countUsers();
  const pages = totalPages(total, PAGE_SIZE);
  const safePage = Math.min(Math.max(1, page), pages);
  const offset = (safePage - 1) * PAGE_SIZE;
  const res = await query(
    `SELECT tu.telegram_id,
            tu.username,
            tu.first_name,
            tu.last_name,
            COUNT(ua.clash_tag)::int AS links
       FROM telegram_users tu
  LEFT JOIN user_accounts ua ON ua.telegram_id = tu.telegram_id
   GROUP BY tu.telegram_id, tu.username, tu.first_name, tu.last_name
   ORDER BY tu.telegram_id ASC
      LIMIT $1 OFFSET $2`,
    [PAGE_SIZE, offset]
  );
  return {
    rows: res.rows || [],
    total,
    page: safePage,
    pages,
    offset,
  };
}

async function fetchAll() {
  const res = await query(
    `SELECT tu.telegram_id,
            tu.username,
            tu.first_name,
            tu.last_name,
            COUNT(ua.clash_tag)::int AS links
       FROM telegram_users tu
  LEFT JOIN user_accounts ua ON ua.telegram_id = tu.telegram_id
   GROUP BY tu.telegram_id, tu.username, tu.first_name, tu.last_name
   ORDER BY tu.telegram_id ASC`
  );
  return res.rows || [];
}

function listKeyboard(userId, page, pages) {
  const nav = [];
  if (page > 1) {
    nav.push({
      text: '◀️',
      callback_data: `us:p:${userId}:${page - 1}`,
    });
  }
  nav.push({
    text: `${page}/${pages}`,
    callback_data: `us:noop`,
  });
  if (page < pages) {
    nav.push({
      text: '▶️',
      callback_data: `us:p:${userId}:${page + 1}`,
    });
  }
  return {
    inline_keyboard: [
      nav,
      [
        {
          text: '📥 CSV',
          callback_data: `us:csv:${userId}`,
        },
      ],
    ],
  };
}

function dmConfirmKeyboard(ownerId, targetId, t) {
  return {
    inline_keyboard: [
      [
        {
          text: t('users.confirm_btn'),
          callback_data: `us:go:${ownerId}:${targetId}`,
        },
        {
          text: t('users.cancel_btn'),
          callback_data: `us:cancel:${ownerId}`,
        },
      ],
    ],
  };
}

function buildListRichHtml(t, data) {
  const { rows, total, page, pages, offset } = data;
  if (total === 0) {
    return `<p>${escapeHtml(t('users.empty'))}</p>`;
  }
  const header = t('users.header', { total, page, pages });
  const hint = t('users.hint');
  const caption = `${page}/${pages}`;
  const table = formatUsersRichHtml(rows, offset, { caption });
  return `<p>${header}</p>\n${table}\n<p>${hint}</p>`;
}

async function sendUsersList(ctx, t, data, replyMarkup) {
  const html = buildListRichHtml(t, data);
  const chatId = ctx.chat?.id ?? ctx.from?.id;
  try {
    return await ctx.telegram.callApi('sendRichMessage', {
      chat_id: chatId,
      rich_message: { html },
      reply_markup: replyMarkup,
    });
  } catch (err) {
    console.warn('[users] sendRichMessage failed, falling back:', err.message);
    const plain =
      data.total === 0
        ? t('users.empty')
        : `${t('users.header', {
            total: data.total,
            page: data.page,
            pages: data.pages,
          })}\n${t('users.hint')}`;
    return ctx.reply(plain, {
      parse_mode: 'HTML',
      reply_markup: replyMarkup,
      disable_web_page_preview: true,
    });
  }
}

async function editUsersList(ctx, t, data, replyMarkup) {
  const html = buildListRichHtml(t, data);
  const chatId = ctx.chat?.id;
  const messageId = ctx.callbackQuery?.message?.message_id;
  if (chatId == null || messageId == null) {
    return sendUsersList(ctx, t, data, replyMarkup);
  }
  try {
    return await ctx.telegram.callApi('editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      rich_message: { html },
      reply_markup: replyMarkup,
    });
  } catch (err) {
    console.warn('[users] edit rich failed, resending:', err.message);
    try {
      await ctx.deleteMessage().catch(() => {});
    } catch (_) {}
    return sendUsersList(ctx, t, data, replyMarkup);
  }
}

async function sendCsv(ctx, t) {
  const rows = await fetchAll();
  if (!rows.length) {
    return ctx.reply(t('users.empty'));
  }
  const csv = formatUsersCsv(rows);
  const buffer = Buffer.from(csv, 'utf8');
  await ctx.replyWithDocument(
    {
      source: buffer,
      filename: 'bot-users.csv',
    },
    { caption: t('users.csv_caption', { total: rows.length }) }
  );
}

async function usersCommand(ctx) {
  const t = ctx.t.bind(ctx);
  const userId = ctx.from?.id;
  if (!isOwner(userId)) {
    return ctx.reply(t('users.owner_only'));
  }

  purgeExpired();

  const raw = (ctx.message?.text || '').replace(/^\/users(@\w+)?\s*/i, '');
  const parsed = parseUsersArgs(raw);

  if (parsed.kind === 'usage') {
    return ctx.reply(t('users.usage'), { parse_mode: 'HTML' });
  }

  if (parsed.kind === 'csv') {
    return sendCsv(ctx, t);
  }

  if (parsed.kind === 'msg') {
    pendingDm.set(Number(userId), {
      telegramId: parsed.telegramId,
      text: parsed.text,
      createdAt: Date.now(),
    });
    const preview =
      parsed.text.length > 500 ? `${parsed.text.slice(0, 500)}…` : parsed.text;
    return ctx.reply(
      t('users.dm_preview', {
        id: parsed.telegramId,
        text: escapeHtml(preview),
      }),
      {
        parse_mode: 'HTML',
        reply_markup: dmConfirmKeyboard(userId, parsed.telegramId, t),
        disable_web_page_preview: true,
      }
    );
  }

  const data = await fetchPage(parsed.page);
  return sendUsersList(
    ctx,
    t,
    data,
    listKeyboard(userId, data.page, data.pages)
  );
}

async function usersAction(ctx) {
  const t = ctx.t.bind(ctx);
  const userId = ctx.from?.id;
  const data = ctx.callbackQuery?.data || '';

  await ctx.answerCbQuery().catch(() => {});

  if (!isOwner(userId)) {
    return ctx.reply(t('users.owner_only'));
  }

  purgeExpired();

  if (data === 'us:noop') return;

  if (data.startsWith('us:cancel:')) {
    const uid = Number(data.slice('us:cancel:'.length));
    if (uid !== Number(userId)) return;
    pendingDm.delete(uid);
    try {
      await ctx.editMessageText(t('users.cancelled'));
    } catch (_) {
      await ctx.reply(t('users.cancelled'));
    }
    return;
  }

  if (data.startsWith('us:csv:')) {
    const uid = Number(data.slice('us:csv:'.length));
    if (uid !== Number(userId)) return;
    return sendCsv(ctx, t);
  }

  const pageMatch = data.match(/^us:p:(\d+):(\d+)$/);
  if (pageMatch) {
    const uid = Number(pageMatch[1]);
    const page = Number(pageMatch[2]);
    if (uid !== Number(userId)) return;
    const listData = await fetchPage(page);
    await editUsersList(
      ctx,
      t,
      listData,
      listKeyboard(userId, listData.page, listData.pages)
    );
    return;
  }

  const goMatch = data.match(/^us:go:(\d+):(\d+)$/);
  if (goMatch) {
    const uid = Number(goMatch[1]);
    const targetId = Number(goMatch[2]);
    if (uid !== Number(userId)) return;

    const row = pendingDm.get(uid);
    if (!row || Number(row.telegramId) !== targetId) {
      try {
        await ctx.editMessageText(t('users.expired'));
      } catch (_) {
        await ctx.reply(t('users.expired'));
      }
      return;
    }
    pendingDm.delete(uid);

    try {
      await ctx.editMessageText(t('users.sending'));
    } catch (_) {
      await ctx.reply(t('users.sending'));
    }

    try {
      await withTelegramRetry(
        () =>
          ctx.telegram.sendMessage(targetId, row.text, {
            disable_web_page_preview: true,
          }),
        { maxRetries: config.telegramMaxRetries }
      );
      await tgLog
        .info(
          'DM sent',
          { targetId, length: row.text.length },
          { module: 'Users' }
        )
        .catch(() => {});
      return ctx.reply(t('users.dm_done', { id: targetId }), {
        parse_mode: 'HTML',
      });
    } catch (err) {
      const msg = String(err.message || err);
      console.warn('[users] dm failed:', msg);
      return ctx.reply(t('users.dm_failed', { id: targetId, message: msg }), {
        parse_mode: 'HTML',
      });
    }
  }
}

module.exports = usersCommand;
module.exports.usersAction = usersAction;
module.exports._pendingDm = pendingDm;
module.exports._fetchPage = fetchPage;
module.exports._formatUsersRichHtml = formatUsersRichHtml;
module.exports._buildListRichHtml = buildListRichHtml;
