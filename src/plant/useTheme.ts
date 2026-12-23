import { useEffect, useState } from "preact/hooks";
import type { Theme } from "./scene_colours.ts";

// The theme of the page as the scene needs it (docs/design/plant_ui.md section 13.5): the reader's choice (`data-theme` of the root element, which the lab's header sets) and, without one, the system's scheme. The
// style sheet decides the same way (plant_tokens.css).

const DARK = "(prefers-color-scheme: dark)";
const themeNow = (): Theme => {
  const chosen = document.documentElement.getAttribute("data-theme");
  return chosen === "dark" || (chosen !== "light" && window.matchMedia(DARK).matches) ? "dark" : "light";
};

export const useTheme = (): Theme => {
  const [theme, setTheme] = useState<Theme>(themeNow);
  useEffect(() => {
    const read = (): void => setTheme(themeNow());
    const system = window.matchMedia(DARK);
    const chosen = new MutationObserver(read);
    system.addEventListener("change", read);
    chosen.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    read();
    return () => {
      system.removeEventListener("change", read);
      chosen.disconnect();
    };
  }, []);
  return theme;
};
