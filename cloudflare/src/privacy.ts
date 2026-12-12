// Pages publiques du service : accueil (GET /) et « Règles de confidentialité » (GET /privacy), en anglais, avec
// leur version française sous /fr et /fr/privacy. La page de confidentialité est demandée par Google pour publier
// l'écran de consentement ; elle décrit ce que fait réellement le service : la garder à jour quand il change.

const UPDATED = '2026-12-12';
const REPO = 'https://github.com/WolfGang-PRoxa/interactive-music-player';
const CONTACT = `${REPO}/issues`;

const FR = `
<h1>Règles de confidentialité</h1>
<p class="muted">Service de compte d'Interactive Music Player (imp.romainpiau.dev) · mise à jour le ${UPDATED}</p>
<p>Interactive Music Player (IMP) est un bot de musique Discord gratuit et open source, avec son tableau de bord et son application de bureau (<a href="${REPO}">github.com/WolfGang-PRoxa/interactive-music-player</a>). Ce service ne sert qu'à une chose : retrouver vos playlists et vos réglages sur chacun de vos ordinateurs, si vous vous connectez avec un compte dans les paramètres du tableau de bord.</p>
<h2>Ce qui est conservé</h2>
<ul>
<li><strong>Vos identités de connexion</strong> : l'identifiant de votre compte GitHub ou Google, et son nom (login GitHub ou adresse e-mail Google), pour reconnaître votre compte.</li>
<li><strong>Vos ordinateurs connectés</strong> : le nom de chaque ordinateur et une empreinte de la clé qui lui est remise.</li>
<li><strong>Vos données IMP</strong> : vos playlists (titres, auteurs, adresses des morceaux, noms des fichiers importés), les réglages propres à chaque morceau (qualité, volume mesuré) et les réglages d'écoute de chaque serveur Discord, avec leur taille et leur date. Les fichiers audio eux-mêmes ne sont jamais envoyés.</li>
</ul>
<h2>Ce qui n'est pas fait</h2>
<ul>
<li>L'accès obtenu auprès de GitHub ou de Google ne sert qu'une fois, à lire votre identité ; il est révoqué aussitôt. Aucun accès à vos dépôts, à vos e-mails ou à vos fichiers n'est demandé.</li>
<li>Vos données ne sont ni vendues, ni partagées, ni utilisées pour de la publicité ou des statistiques. Aucun cookie n'est déposé.</li>
</ul>
<h2>Où et combien de temps</h2>
<p>Les données sont hébergées par Cloudflare (Workers, R2, D1), chiffrées au repos par Cloudflare, sans chiffrement de bout en bout. Une donnée supprimée dans IMP est effacée du service après 30 jours. Cloudflare garde des journaux techniques des requêtes pendant une durée limitée.</p>
<h2>Vos choix</h2>
<p>Vous pouvez à tout moment vous déconnecter ou retirer une identité dans les paramètres du tableau de bord : les données restent sur vos ordinateurs. Pour faire supprimer votre compte et toutes ses données du service, ou pour toute question : <a href="${CONTACT}">${CONTACT}</a>.</p>
`;

const EN = `
<h1>Privacy policy</h1>
<p class="muted">Interactive Music Player account service (imp.romainpiau.dev) · updated ${UPDATED}</p>
<p>Interactive Music Player (IMP) is a free, open source Discord music bot, with its dashboard and desktop app (<a href="${REPO}">github.com/WolfGang-PRoxa/interactive-music-player</a>). This service has one purpose: finding your playlists and settings on each of your computers, if you sign in with an account in the dashboard's settings.</p>
<h2>What is stored</h2>
<ul>
<li><strong>Your sign-in identities</strong>: the ID of your GitHub or Google account and its name (GitHub login or Google email address), to recognize your account.</li>
<li><strong>Your connected computers</strong>: each computer's name and a hash of the key given to it.</li>
<li><strong>Your IMP data</strong>: your playlists (titles, artists, track addresses, names of imported files), per-track settings (quality, measured loudness) and the listening settings of each Discord server, with their size and date. Audio files themselves are never sent.</li>
</ul>
<h2>What is not done</h2>
<ul>
<li>The access obtained from GitHub or Google is used once, to read your identity, then revoked at once. No access to your repositories, emails or files is requested.</li>
<li>Your data is not sold, shared, or used for advertising or analytics. No cookies are set.</li>
</ul>
<h2>Where and for how long</h2>
<p>Data is hosted by Cloudflare (Workers, R2, D1), encrypted at rest by Cloudflare, without end-to-end encryption. Data deleted in IMP is erased from the service after 30 days. Cloudflare keeps technical request logs for a limited time.</p>
<h2>Your choices</h2>
<p>You can sign out or remove an identity at any time in the dashboard's settings: the data stays on your computers. To have your account and all its data deleted from the service, or for any question: <a href="${CONTACT}">${CONTACT}</a>.</p>
`;

type Lang = 'en' | 'fr';

const HOME = {
  en: `
<h1>Interactive Music Player account service</h1>
<p>This service lets <a href="${REPO}">Interactive Music Player</a>, a free, open source Discord music bot, find your playlists and settings on each of your computers. You sign in from the dashboard's settings with a GitHub or Google account; there is nothing to do on this page.</p>
<p><a href="/privacy">Privacy policy</a> · <a href="${REPO}">Source code</a></p>`,
  fr: `
<h1>Service de compte d'Interactive Music Player</h1>
<p>Ce service permet à <a href="${REPO}">Interactive Music Player</a>, un bot de musique Discord gratuit et open source, de retrouver vos playlists et vos réglages sur chacun de vos ordinateurs. La connexion se fait depuis les paramètres du tableau de bord, avec un compte GitHub ou Google : il n'y a rien à faire sur cette page.</p>
<p><a href="/fr/privacy">Règles de confidentialité</a> · <a href="${REPO}">Code source</a></p>`,
};

const TITLES = {
  home: { en: 'Interactive Music Player account service', fr: "Service de compte d'Interactive Music Player" },
  privacy: {
    en: 'Interactive Music Player · Privacy policy',
    fr: 'Interactive Music Player · Règles de confidentialité',
  },
};

/** Lien vers la même page dans l'autre langue. */
const SWITCH = {
  home: {
    en: '<a href="/fr" lang="fr" hreflang="fr">Français</a>',
    fr: '<a href="/" lang="en" hreflang="en">English</a>',
  },
  privacy: {
    en: '<a href="/fr/privacy" lang="fr" hreflang="fr">Français</a>',
    fr: '<a href="/privacy" lang="en" hreflang="en">English</a>',
  },
};

function htmlPage(kind: 'home' | 'privacy', lang: Lang, body: string): Response {
  const html = `<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${TITLES[kind][lang]}</title>
<style>body{margin:0;background:#0a090f;color:#e4e4e7;font:16px/1.55 system-ui,'Segoe UI',sans-serif}
main{max-width:46rem;margin:32px auto;padding:32px 40px;border-radius:18px;background:#16141f;box-shadow:0 12px 40px rgba(0,0,0,.45)}
h1{margin:0 0 4px;color:#b073ff;font-size:1.5rem}h2{margin:24px 0 6px;font-size:1.05rem}a{color:#4f9dff}
.muted{margin-top:0;color:#a1a1aa;font-size:.9rem}nav{text-align:right;font-size:.9rem}</style>
<main><nav>${SWITCH[kind][lang]}</nav>${body}</main></html>`;
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'Content-Language': lang,
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
}

export const privacyPage = (lang: Lang = 'en'): Response => htmlPage('privacy', lang, lang === 'fr' ? FR : EN);
export const homePage = (lang: Lang = 'en'): Response => htmlPage('home', lang, HOME[lang]);
