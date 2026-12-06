// Placeholder for the expanded page: a developer's panel over the server.
// Bare buttons for every route and the JSON that comes back. It exists so the
// server can be play-tested on Reddit before the real UI lands. Nothing here
// is the design, and nothing here trusts the response beyond what it shows.

import './index.css';

import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { GUEST_PARAM } from '../shared/api.ts';
import { isRecord } from '../shared/rules.ts';

type Reply = {
  text: string;
  guest: string | null;
  hand: number[];
  dots: number[];
};

const numbers = (x: unknown): number[] =>
  Array.isArray(x) ? x.filter((n): n is number => typeof n === 'number') : [];

// The few things the panel needs out of a response, checked as it reads them.
const replyOf = (data: unknown): Reply => {
  const state = isRecord(data) ? data['state'] : undefined;
  const guest = isRecord(state) ? state['guest'] : undefined;
  const sitting = isRecord(state) ? state['sitting'] : undefined;
  return {
    text: JSON.stringify(data, null, 2),
    guest: typeof guest === 'string' ? guest : null,
    hand: isRecord(sitting) ? numbers(sitting['hand']) : [],
    dots: isRecord(sitting) ? numbers(sitting['dots']) : [],
  };
};

const EMPTY: Reply = { text: '', guest: null, hand: [], dots: [] };
const SAMPLE_RULE = '{"tier":1,"a":{"trait":"ring","value":0,"has":true}}';

type Answer = { reply: Reply | null; status: string };

// One round trip. Never throws: a failure is a status line.
const ask = async (
  path: string,
  body?: Record<string, unknown>
): Promise<Answer> => {
  try {
    const res =
      body === undefined
        ? await fetch(path)
        : await fetch(path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
    const data: unknown = await res.json();
    return { reply: replyOf(data), status: `${path} answered ${res.status}` };
  } catch (error) {
    return { reply: null, status: `${path} failed: ${String(error)}` };
  }
};

export const Panel = () => {
  const [reply, setReply] = useState<Reply>(EMPTY);
  const [status, setStatus] = useState('loading');
  const [rule, setRule] = useState(SAMPLE_RULE);
  const [note, setNote] = useState('');

  const show = useCallback((answer: Answer) => {
    if (answer.reply !== null) setReply(answer.reply);
    setStatus(answer.status);
  }, []);

  const send = (path: string, body?: Record<string, unknown>) => {
    setStatus(`${path} ...`);
    void ask(path, body).then(show);
  };

  useEffect(() => {
    let current = true;
    void ask('/api/patch').then((answer) => {
      if (current) show(answer);
    });
    return () => {
      current = false;
    };
  }, [show]);

  const { guest } = reply;
  const query =
    guest === null ? '' : `?${GUEST_PARAM}=${encodeURIComponent(guest)}`;
  const call = () => {
    try {
      const parsed: unknown = JSON.parse(rule);
      send('/api/call', { rule: parsed });
    } catch {
      setStatus('the rule is not JSON');
    }
  };
  const button = 'border border-neutral-900 px-2 py-1';

  return (
    <main className="flex min-h-full flex-col gap-2 p-3 font-mono text-xs text-neutral-900">
      <h1 className="text-sm font-bold">Probably Edible (debug build)</h1>
      <p>{status}</p>
      <div className="flex flex-wrap gap-2">
        <button className={button} onClick={() => send(`/api/patch${query}`)}>
          patch
        </button>
        <button
          className={button}
          onClick={() => send('/api/sitting/start', { guest })}
        >
          start sitting
        </button>
        {reply.hand.map((species, i) => (
          <button
            key={species}
            className={button}
            onClick={() => send('/api/eat', { species, guest })}
          >
            eat {species} ({reply.dots[i] ?? '?'} dots)
          </button>
        ))}
        <button
          className={button}
          onClick={() => send(`/api/lifelist${query}`)}
        >
          life list
        </button>
        <button className={button} onClick={() => send(`/api/guide${query}`)}>
          guide
        </button>
      </div>
      <div className="flex gap-2">
        <input
          className="min-w-0 flex-1 border border-neutral-400 px-2 py-1"
          aria-label="rule as JSON"
          value={rule}
          onChange={(event) => setRule(event.target.value)}
        />
        <button className={button} onClick={call}>
          call it
        </button>
      </div>
      <div className="flex gap-2">
        <input
          className="min-w-0 flex-1 border border-neutral-400 px-2 py-1"
          aria-label="your own sentence"
          placeholder="your own sentence (posted as a comment)"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <button
          className={button}
          onClick={() => send('/api/share', { text: note })}
        >
          share
        </button>
      </div>
      <pre className="whitespace-pre-wrap break-all border border-neutral-300 p-2">
        {reply.text}
      </pre>
    </main>
  );
};

const root = document.getElementById('root');
if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <Panel />
    </StrictMode>
  );
}
