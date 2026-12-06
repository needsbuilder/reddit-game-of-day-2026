// Placeholder for the feed card. It exists so the server can be play-tested
// on Reddit before the real card lands: it shows the post's data and one
// button into the expanded page. Nothing here is the design.

import './index.css';

import { context, requestExpandedMode } from '@devvit/web/client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { parsePostCard } from '../shared/api.ts';

export const Splash = () => {
  const card = parsePostCard(context.postData);
  return (
    <main className="flex h-full flex-col gap-3 overflow-hidden p-4 font-mono text-sm text-neutral-900">
      <h1 className="text-base font-bold">
        Probably Edible{card === null ? '' : ` No. ${card.no}`} (debug build)
      </h1>
      <pre className="min-h-0 flex-1 overflow-hidden whitespace-pre-wrap border border-neutral-300 p-2 text-xs">
        {JSON.stringify(context.postData ?? null, null, 2)}
      </pre>
      <button
        className="border border-neutral-900 px-4 py-2"
        onClick={(event) => requestExpandedMode(event.nativeEvent, 'game')}
      >
        Forage
      </button>
      <p className="text-xs text-neutral-600">
        None of these exist. Do not eat real mushrooms because of a game.
      </p>
    </main>
  );
};

const root = document.getElementById('root');
if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <Splash />
    </StrictMode>
  );
}
