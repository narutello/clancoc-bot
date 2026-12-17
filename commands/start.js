const { upsertTelegramUser } = require('../services/linkService');
const { ensureUserLanguage } = require('../services/settingsService');
const { tgLog } = require('../utils/telegramLogger');

module.exports = async function startCommand(ctx) {
  if (ctx.from) {
    try {
      await upsertTelegramUser(ctx.from);
      if (!ctx.chat?.type || ctx.chat.type === 'private') {
        await ensureUserLanguage(ctx.from.id, ctx.from.language_code);
      }
    } catch (err) {
      console.warn('[/start] user bootstrap failed:', err.message);
    }

    const payload = String(ctx.message?.text || '')
      .replace(/^\/start(?:@\w+)?\s*/i, '')
      .trim()
      .slice(0, 200);

    // Fire-and-forget: never block the welcome reply on the log channel.
    tgLog
      .info(
        'User started the bot',
        {
          userId: ctx.from.id,
          username: ctx.from.username || null,
          firstName: ctx.from.first_name || null,
          lastName: ctx.from.last_name || null,
          language: ctx.from.language_code || null,
          chatType: ctx.chat?.type || null,
          payload: payload || null,
        },
        { module: 'Start' }
      )
      .catch(() => {});
  }

  const text = ctx.t
    ? ctx.t('start.message')
    : 'Hi! Use /help and /setting.';

  return ctx.reply(text, {
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  });
};
