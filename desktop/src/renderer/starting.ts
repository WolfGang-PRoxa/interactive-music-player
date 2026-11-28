/*
 * Page d'attente de la fenêtre principale.
 *
 * La même fenêtre charge ensuite le tableau de bord, servi par le bot.
 * L'application lui transmet l'étape en cours (voir `sendStarting` dans
 * src/main/index.ts).
 */

interface StartingState {
  caption?: string;
  progress?: number | null;
}

declare global {
  interface Window {
    impStarting?: { onState(callback: (state: StartingState) => void): void };
  }
}

{
  const caption = document.getElementById('caption')!;
  const track = document.getElementById('track')!;
  const bar = document.getElementById('bar')!;

  const paint = ({ caption: text, progress }: StartingState = {}): void => {
    if (text) caption.textContent = text;
    const measured = typeof progress === 'number';
    track.classList.toggle('indeterminate', !measured);
    bar.style.width = measured ? `${Math.round(progress * 100)}%` : '';
  };

  window.impStarting?.onState(paint);
  paint({});
}

export {};
