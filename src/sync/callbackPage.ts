/**
 * callbackPage — La page que voit le navigateur du système au retour de la
 * connexion au compte (`/sync/callback`), en anglais ou en français selon la
 * langue du navigateur.
 */

const TEXTS = {
  en: {
    signin: ['Signed in', 'Interactive Music Player is now connected to your account. You can close this tab.'],
    link: ['Account added', 'The account was added to your Interactive Music Player account. You can close this tab.'],
    failed: ['Sign-in failed', 'Start again from the settings of the Interactive Music Player dashboard.'],
  },
  fr: {
    signin: [
      'Connexion réussie',
      'Interactive Music Player est maintenant connecté à votre compte. Vous pouvez fermer cet onglet.',
    ],
    link: [
      'Compte ajouté',
      'Le compte a été ajouté à votre compte Interactive Music Player. Vous pouvez fermer cet onglet.',
    ],
    failed: [
      'Échec de la connexion',
      'Recommencez depuis les paramètres du tableau de bord d’Interactive Music Player.',
    ],
  },
};

const HTML_ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (s: unknown): string => String(s).replace(/[&<>"']/g, (c) => HTML_ENTITIES[c]);

function syncCallbackPage(
  result: { ok: boolean; kind?: string; message?: string },
  acceptLanguage: string | undefined,
) {
  const lang = /^\s*fr\b/i.test(String(acceptLanguage || '')) ? 'fr' : 'en';
  const [title, text] = TEXTS[lang][result.ok ? (result.kind === 'link' ? 'link' : 'signin') : 'failed'];
  const detail = !result.ok && result.message ? `<p class="detail">${escape(result.message)}</p>` : '';
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Interactive Music Player</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;
background:#0a090f;color:#e4e4e7;font:16px system-ui,'Segoe UI',sans-serif}main{max-width:32rem;margin:24px;
padding:28px 32px;border-radius:18px;background:#16141f;box-shadow:0 12px 40px rgba(0,0,0,.45)}
h1{margin:0 0 12px;color:#b073ff;font-size:1.3rem}p{margin:0;line-height:1.5}.detail{margin-top:12px;color:#a1a1aa}</style>
<main><h1>${escape(title)}</h1><p>${escape(text)}</p>${detail}</main></html>`;
}

export { syncCallbackPage };
