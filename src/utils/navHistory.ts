/**
 * Lightweight in-app navigation history stack.
 *
 * On iOS Safari and iOS Add-to-Home-Screen PWAs, iOS frequently suspends and
 * reloads background tabs, which wipes React Navigation's in-memory stack so
 * `router.canGoBack()` becomes `false`. Keeping a small stack of visited
 * in-app routes in memory (and mirrored to `sessionStorage` on web) lets the
 * Back button reliably return to the actual previous page instead of getting
 * stuck or jumping to the wrong fallback screen.
 */

const STORAGE_KEY = 'tripsplit:nav-stack';
const MAX_ENTRIES = 30;

/** Auth/splash routes that a signed-in Back press should never bounce back to. */
const IGNORED_PREFIXES = ['/auth', '/verify-email', '/account-setup', '/onboarding'];

let stack: string[] | null = null;

function normalizePath(path: string | null | undefined): string {
  if (!path) return '';
  const clean = path.split(/[?#]/, 1)[0].trim();
  if (!clean) return '';
  if (clean.length > 1 && clean.endsWith('/')) return clean.slice(0, -1);
  return clean;
}

function isTrackable(path: string): boolean {
  if (!path || path === '/') return false;
  return !IGNORED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

function getSessionStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // Private browsing or restricted environments may deny sessionStorage.
  }
  return null;
}

function ensureLoaded(): string[] {
  if (stack !== null) return stack;
  const storage = getSessionStorage();
  if (storage) {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          stack = parsed.filter((entry): entry is string => typeof entry === 'string' && isTrackable(entry));
          return stack;
        }
      }
    } catch {
      // Fall back to empty stack.
    }
  }
  stack = [];
  return stack;
}

function persist(next: string[]): void {
  stack = next;
  const storage = getSessionStorage();
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota/security errors.
    }
  }
}

/** Records a visited route so Back knows where the user came from. */
export function recordRoute(pathname: string | null | undefined): void {
  const path = normalizePath(pathname);
  if (!isTrackable(path)) return;

  const current = ensureLoaded();
  const top = current[current.length - 1];
  if (top === path) return;

  // If the user just went back to the previous page, pop instead of growing.
  if (current.length >= 2 && current[current.length - 2] === path) {
    persist(current.slice(0, -1));
    return;
  }

  const next = [...current, path];
  persist(next.length > MAX_ENTRIES ? next.slice(next.length - MAX_ENTRIES) : next);
}

/** Returns the previous route before `currentPathname`, without modifying the stack. */
export function peekPreviousRoute(currentPathname: string | null | undefined): string | null {
  const path = normalizePath(currentPathname);
  const current = ensureLoaded();
  if (current.length === 0) return null;

  const top = current[current.length - 1];
  if (top === path) {
    return current.length >= 2 ? current[current.length - 2] : null;
  }
  return top !== path ? top : null;
}

/** Pops `currentPathname` (if on top) and returns the previous route, if any. */
export function popPreviousRoute(currentPathname: string | null | undefined): string | null {
  const path = normalizePath(currentPathname);
  const current = ensureLoaded();
  if (current.length === 0) return null;

  if (current[current.length - 1] === path) {
    const trimmed = current.slice(0, -1);
    persist(trimmed);
    return trimmed.length > 0 ? trimmed[trimmed.length - 1] : null;
  }
  return current[current.length - 1] ?? null;
}

/** Clears tracked history (used on sign-out and in unit tests). */
export function resetNavHistory(): void {
  stack = [];
  const storage = getSessionStorage();
  if (storage) {
    try {
      storage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
  }
}
