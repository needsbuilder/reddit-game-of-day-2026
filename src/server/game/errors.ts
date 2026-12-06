// Errors the game raises on purpose. Anything else that is thrown is a fault
// (the store, Reddit, a corrupt record) and reaches the client as
// 'unavailable'.

import type { ErrorCode } from '../../shared/api.ts';

export class GameError extends Error {
  code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'GameError';
    this.code = code;
  }
}

/**
 * An error as one log line that cannot carry a secret: the name and the
 * start of the message, cut at the first brace or bracket so that no stored
 * record (an opened flush, a Log row) is ever echoed into the logs.
 */
export const describeError = (error: unknown): string => {
  if (!(error instanceof Error)) return 'a non-error was thrown';
  const message = error.message.replace(/[{[].*$/s, '(cut)').slice(0, 160);
  return `${error.name}: ${message}`;
};
