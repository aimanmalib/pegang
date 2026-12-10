// Header switch between the paper and the night ledger themes (J4f). A toggle button: pressed = dark. The drawn mark shows the
// theme the button turns on (a crescent on paper, a sun at night); the label comes from config/i18n.
import { useTheme } from "../theme";
import { useUi } from "../ui";

export function ThemeSwitch() {
  const { t } = useUi();
  const [theme, toggle] = useTheme();
  const dark = theme === "dark";
  return (
    <button
      type="button"
      className="theme"
      aria-pressed={dark}
      onClick={toggle}
      title={t.nav.themeDark}
    >
      <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        {dark ? (
          <g
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          >
            <circle cx="10" cy="10" r="3.5" />
            <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4" />
          </g>
        ) : (
          <path
            d="M15.5 12.6A6.5 6.5 0 0 1 7.4 4.5a6.5 6.5 0 1 0 8.1 8.1Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        )}
      </svg>
      <span className="sr-only">{t.nav.themeDark}</span>
    </button>
  );
}
