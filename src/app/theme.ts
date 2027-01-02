export type ThemeMode = "dark" | "light";

const THEME_STORAGE_KEY = "stadiumops.theme";
const DEFAULT_THEME: ThemeMode = "dark";

function readStoredTheme(): ThemeMode | null {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return raw === "dark" || raw === "light" ? raw : null;
  } catch {
    return null;
  }
}

export function resolveInitialTheme(): ThemeMode {
  if (typeof window === "undefined") {
    return DEFAULT_THEME;
  }

  const stored = readStoredTheme();
  if (stored) {
    return stored;
  }

  // Command center opens in dark mode by default; explicit OS dark preference
  // matches directly and any manual toggle persists in localStorage.
  if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return DEFAULT_THEME;
}

export function applyTheme(theme: ThemeMode): void {
  if (typeof document === "undefined") {
    return;
  }
  document.documentElement.dataset["theme"] = theme;
}

export function persistTheme(theme: ThemeMode): void {
  applyTheme(theme);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage may be unavailable in strict privacy contexts.
  }
}

export function toggleTheme(current: ThemeMode): ThemeMode {
  const next: ThemeMode = current === "dark" ? "light" : "dark";
  persistTheme(next);
  return next;
}
