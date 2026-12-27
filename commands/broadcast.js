/**
 * /broadcast — owner-only manual message to the clan group or bot users.
 *
 * Flow: parse → preview + confirm → send with light rate limiting → report.
 * Supports plain text args, or reply to text / photo / video / GIF / etc.
 */
const config = require('../config');
const { query } = require('../database');
const { withTelegramRetry } = require('../utils/telegramSafe');
const { tgLog } = require('../utils/telegramLogger');
const { escapeHtml } = require('../utils/helpers');
const {
  parseBroadcastArgs,
  normalizeTarget,
  sleep,
} = require('../services/broadcastService');

/** @type {Map<number, { target: string, payload: object, createdAt: number }>} */
const pending = new Map();
const PENDING_TTL_MS = 10 * 60 * 1000;
const SEND_GAP_MS = 40;

function isOwner(userId) {
  return userId != null && Number(userId) === Number(config.ownerTelegramId);
}

function purgeExpired() {
  const now = Date.now();
  for (const [id, row] of pending.entries()) {
    if (now - row.createdAt > PENDING_TTL_MS) pending.delete(id);
  }
}

/**
 * Detect media + caption/text from a replied Telegram message.
 * @returns {{ kind: 'text', text: string } | { kind: 'copy', fromChatId: number, messageId: number, mediaType: string, caption: string } | null}
 */
function extractFromReply(reply) {
  if (!reply) return null;

  const caption = String(reply.text || reply.caption || '')
    .trim()
    .slice(0, 4000);

  let mediaType = null;
  if (reply.animation) mediaType = 'animation';
  else if (reply.photo) mediaType = 'photo';
  else if (reply.video) mediaType = 'video';
  else if (reply.video_note) mediaType = 'video_note';
  else if (reply.sticker) mediaType = 'sticker';
  else if (reply.voice) mediaType = 'voice';
  else if (reply.audio) mediaType = 'audio';
  else if (reply.document) mediaType = 'document';

  if (mediaType) {
    const chatId = reply.chat?.id;
    const messageId = reply.message_id;
    if (chatId == null || messageId == null) return null;
    return {
      kind: 'copy',
      fromChatId: chatId,
      messageId,
      mediaType,
      caption,
    };
  }

  if (caption) return { kind: 'text', text: caption };
  return null;
}

function payloadPreviewLabel(payload) {
  if (!payload) return '';
  if (payload.kind === 'text') return payload.text || '';
  const labels = {
    animation: 'GIF',
    photo: 'Photo',
    video: 'Video',
    video_note: 'Video note',
    sticker: 'Sticker',
    voice: 'Voice',
    audio: 'Audio',
    document: 'Document',
  };
  const kind = labels[payload.mediaType] || 'Media';
  if (payload.caption) return `📎 ${kind}\n${payload.caption}`;
  return `📎 ${kind}`;
}

async function listUserIds() {
  const res = await query(
    `SELECT telegram_id FROM telegram_users ORDER BY telegram_id ASC`
  );
  return (res.rows || [])
    .map((r) => Number(r.telegram_id))
    .filter((id) => Number.isFinite(id));
}

function confirmKeyboard(userId, target, t) {
  return {
    inline_keyboard: [
      [
        {
          text: t('broadcast.confirm_btn'),
          callback_data: `bc:go:${userId}:${target}`,
        },
        {
          text: t('broadcast.cancel_btn'),
          callback_data: `bc:cancel:${userId}`,
        },
      ],
    ],
  };
}

function previewText(t, target, payload, count) {
  const targetLabel =
    target === 'group' ? t('broadcast.target_group') : t('broadcast.target_users');
  const raw = payloadPreviewLabel(payload);
  const preview = raw.length > 500 ? `${raw.slice(0, 500)}…` : raw;
  return t('broadcast.preview', {
    target: targetLabel,
    count,
    text: escapeHtml(preview),
  });
}

async function resolveRecipientCount(target) {
  if (target === 'group') {
    return config.telegramGroupId ? 1 : 0;
  }
  const ids = await listUserIds();
  return ids.length;
}

async function broadcastCommand(ctx) {
  const t = ctx.t.bind(ctx);
  const userId = ctx.from?.id;
  if (!isOwner(userId)) {
    return ctx.reply(t('broadcast.owner_only'));
  }

  purgeExpired();

  const raw = (ctx.message?.text || '').replace(/^\/broadcast(@\w+)?\s*/i, '');
  let target = null;
  let payload = null;

  const parsed = parseBroadcastArgs(raw);
  if (parsed) {
    target = parsed.target;
    payload = { kind: 'text', text: parsed.text };
  } else {
    // Reply mode: /broadcast group|users  (content from replied message)
    const parts = raw.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 1) {
      target = normalizeTarget(parts[0]);
      const extracted = extractFromReply(ctx.message?.reply_to_message);
      if (target && extracted) payload = extracted;
    }
  }

  if (!target || !payload) {
    return ctx.reply(t('broadcast.usage'), { parse_mode: 'HTML' });
  }

  if (target === 'group' && !config.telegramGroupId) {
    return ctx.reply(t('broadcast.no_group'), { parse_mode: 'HTML' });
  }

  const count = await resolveRecipientCount(target);
  if (count === 0) {
    return ctx.reply(
      target === 'group' ? t('broadcast.no_group') : t('broadcast.no_users'),
      { parse_mode: 'HTML' }
    );
  }

  pending.set(Number(userId), {
    target,
    payload,
    createdAt: Date.now(),
  });

  return ctx.reply(previewText(t, target, payload, count), {
    parse_mode: 'HTML',
    reply_markup: confirmKeyboard(userId, target, t),
    disable_web_page_preview: true,
  });
}

async function sendOne(telegram, chatId, payload) {
  await withTelegramRetry(
    async () => {
      if (payload.kind === 'copy') {
        return telegram.copyMessage(
          chatId,
          payload.fromChatId,
          payload.messageId
        );
      }
      return telegram.sendMessage(chatId, payload.text, {
        disable_web_page_preview: true,
      });
    },
    { maxRetries: config.telegramMaxRetries }
  );
}

async function runBroadcast(ctx, target, payload) {
  let ok = 0;
  let blocked = 0;
  let failed = 0;

  if (target === 'group') {
    try {
      await sendOne(ctx.telegram, config.telegramGroupId, payload);
      ok = 1;
    } catch (err) {
      failed = 1;
      console.warn('[broadcast] group send failed:', err.message);
    }
    return { ok, blocked, failed, total: 1 };
  }

  const ids = await listUserIds();
  for (const id of ids) {
    try {
      await sendOne(ctx.telegram, id, payload);
      ok += 1;
    } catch (err) {
      const msg = String(err.message || '');
      if (
        /blocked|deactivated|chat not found|user is deactivated|bot was blocked/i.test(
          msg
        )
      ) {
        blocked += 1;
      } else {
        failed += 1;
        console.warn(`[broadcast] user ${id} failed:`, msg);
      }
    }
    await sleep(SEND_GAP_MS);
  }
  return { ok, blocked, failed, total: ids.length };
}

async function broadcastAction(ctx) {
  const t = ctx.t.bind(ctx);
  const userId = ctx.from?.id;
  const data = ctx.callbackQuery?.data || '';

  await ctx.answerCbQuery().catch(() => {});

  if (!isOwner(userId)) {
    return ctx.reply(t('broadcast.owner_only'));
  }

  purgeExpired();

  if (data.startsWith('bc:cancel:')) {
    const uid = Number(data.slice('bc:cancel:'.length));
    if (uid !== Number(userId)) return;
    pending.delete(uid);
    try {
      await ctx.editMessageText(t('broadcast.cancelled'));
    } catch (_) {
      await ctx.reply(t('broadcast.cancelled'));
    }
    return;
  }

  const m = data.match(/^bc:go:(\d+):(group|users)$/);
  if (!m) return;
  const uid = Number(m[1]);
  const target = m[2];
  if (uid !== Number(userId)) return;

  const row = pending.get(uid);
  if (!row || row.target !== target) {
    try {
      await ctx.editMessageText(t('broadcast.expired'));
    } catch (_) {
      await ctx.reply(t('broadcast.expired'));
    }
    return;
  }
  pending.delete(uid);

  try {
    await ctx.editMessageText(t('broadcast.sending'));
  } catch (_) {
    await ctx.reply(t('broadcast.sending'));
  }

  const result = await runBroadcast(ctx, target, row.payload);

  await tgLog
    .info(
      'Broadcast finished',
      {
        target,
        kind: row.payload?.kind || 'text',
        mediaType: row.payload?.mediaType || null,
        ok: result.ok,
        blocked: result.blocked,
        failed: result.failed,
        total: result.total,
      },
      { module: 'Broadcast' }
    )
    .catch(() => {});

  const summary = t('broadcast.done', {
    ok: result.ok,
    blocked: result.blocked,
    failed: result.failed,
    total: result.total,
  });
  return ctx.reply(summary, { parse_mode: 'HTML' });
}

module.exports = broadcastCommand;
module.exports.broadcastAction = broadcastAction;
module.exports._pending = pending;
module.exports._listUserIds = listUserIds;
module.exports._runBroadcast = runBroadcast;
module.exports._extractFromReply = extractFromReply;
module.exports._payloadPreviewLabel = payloadPreviewLabel;
