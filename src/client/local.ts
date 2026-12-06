// Per-viewer conveniences kept in localStorage: the sound switch, which
// field-guide pages have been seen, whether the margin note has been read, a
// guest's token. Every access is wrapped: storage can be missing, full or
// blocked, and the page must work the same without it. Nothing here is state
// that has to survive: Reddit clears it on every app version anyway.

const PREFIX = 'pe:';

export const readLocal = (key: string): string | null => {
  try {
    return window.localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
};

export const writeLocal = (key: string, value: string | null): void => {
  try {
    if (value === null) window.localStorage.removeItem(PREFIX + key);
    else window.localStorage.setItem(PREFIX + key, value);
  } catch {
    // Not kept. The page works the same without it.
  }
};
