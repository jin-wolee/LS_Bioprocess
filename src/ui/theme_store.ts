// The theme the reader chose, kept over a reload (docs/design/lab_ui.md section 32.2). The explainer keeps its theme under this key (site/infographic/src/app.js): on Pages the two pages are one origin, so the
// choice made on one is the other's, as the language is (src/i18n/index.ts). The explainer has a theme the lab does not ("neon"): the lab then follows the system and leaves the key alone, because it writes the
// key only when the reader chooses. localStorage can be blocked, so every access is in try/catch.
export type Theme = "auto" | "light" | "dark";

const STORAGE_KEY = "sll.theme";

export const savedTheme = (): Theme => {
  try {
    const kept = localStorage.getItem(STORAGE_KEY);
    return kept === "light" || kept === "dark" ? kept : "auto";
  } catch {
    return "auto";
  }
};

export const saveTheme = (theme: Theme): void => {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // blocked storage: the choice lasts for this visit only
  }
};
