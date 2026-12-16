import { THEMES } from "../theme";
import { issuerArt } from "../theme/tokens";
import type { ThemeMode } from "../theme/schema";

/**
 * Theme picker. Every preview is painted from the bundled theme document and
 * shows the same sample scene: title, net position, composition, and card art.
 */
export function ThemePicker({
  value,
  mode,
  navigation,
  onChange,
}: {
  value: string;
  mode: ThemeMode;
  navigation: "sidebar" | "topbar";
  onChange: (themeId: string) => void;
}) {
  return (
    <div className="theme-picker">
      <div className="theme-picker-head">
        <span className="field-label">Editions</span>
        <span className="fine-print">
          Type, colour, shape, chart form, and card art change with the edition.
        </span>
      </div>
      <div className="theme-grid" role="group" aria-label="Edition">
        {THEMES.map((theme) => {
          const palette = theme.modes[mode];
          const art = issuerArt(theme, "Chase");
          const selected = theme.id === value;
          const chart = palette.chart;
          const composition = theme.options.overview.composition;
          const ring = `conic-gradient(${chart
            .slice(0, 5)
            .map((color, index, colors) => {
              const start = (index / colors.length) * 100;
              const end = ((index + 1) / colors.length) * 100;
              return `${color} ${start}% ${end}%`;
            })
            .join(", ")})`;
          return (
            <button
              key={theme.id}
              type="button"
              className={`theme-card${selected ? " theme-card-selected" : ""}`}
              aria-pressed={selected}
              aria-label={`${theme.name} edition`}
              onClick={() => onChange(theme.id)}
            >
              <span
                className="theme-preview"
                aria-hidden="true"
                style={{
                  background: palette.bg,
                  color: palette.text,
                  fontFamily: theme.type.sans,
                  borderRadius: Math.max(2, theme.shape.panelRadius - 3),
                }}
              >
                {navigation === "sidebar" ? (
                  <span className="theme-preview-side" style={{ background: palette.sidebar }}>
                    <span className="theme-preview-mark" style={{ background: palette.accent }} />
                    <span className="theme-preview-navline" style={{ background: palette.text }} />
                    <span
                      className="theme-preview-navline theme-preview-navline-short"
                      style={{ background: palette.muted }}
                    />
                    <span
                      className="theme-preview-navline"
                      style={{ background: palette.borderStrong }}
                    />
                  </span>
                ) : null}
                <span className="theme-preview-body">
                  <span className="theme-preview-topline">
                    <span className="theme-preview-kicker" style={{ color: palette.accentInk }}>
                      Balances
                    </span>
                    <span
                      className="theme-preview-action"
                      style={{ background: palette.accent, color: palette.onAccent }}
                    >
                      +
                    </span>
                  </span>
                  <span
                    className="theme-preview-title"
                    style={{
                      color: palette.text,
                      fontFamily: theme.type.display,
                      fontWeight: theme.type.displayWeight,
                      letterSpacing: `${theme.type.displayTracking}em`,
                    }}
                  >
                    Overview
                  </span>
                  <span
                    className="theme-preview-hero"
                    style={{
                      color: palette.text,
                      fontFamily: theme.type.display,
                      fontWeight: theme.type.displayWeight,
                      letterSpacing: `${theme.type.displayTracking}em`,
                    }}
                  >
                    −$4,375.00
                  </span>
                  <span className="theme-preview-caption" style={{ color: palette.text2 }}>
                    net position
                  </span>
                  <span className="theme-preview-foot">
                    {composition === "ring" ? (
                      <span className="theme-preview-ring" style={{ background: ring }}>
                        <span style={{ background: palette.surface }} />
                      </span>
                    ) : composition === "ranked-bars" ? (
                      <span className="theme-preview-bars">
                        {chart.slice(0, 3).map((color, index) => (
                          <span
                            key={`${theme.id}-${color}-${index}`}
                            style={{
                              background: color,
                              width: `${70 - index * 16}%`,
                            }}
                          />
                        ))}
                      </span>
                    ) : null}
                    {theme.options.cardArt === "faces" ? (
                      <span
                        className="theme-preview-card"
                        style={{
                          background: `linear-gradient(140deg, ${art.from}, ${art.to})`,
                          color: art.ink,
                          borderRadius: Math.max(2, theme.shape.cardRadius - 4),
                        }}
                      >
                        <span>•••• 4101</span>
                        <span className="theme-preview-card-rule" />
                      </span>
                    ) : (
                      <span
                        className="theme-preview-tile"
                        style={{
                          background: palette.surface,
                          borderColor: palette.borderStrong,
                          borderRadius: Math.max(2, theme.shape.panelRadius - 4),
                        }}
                      >
                        <span style={{ background: palette.text }} />
                        <span style={{ background: palette.muted }} />
                      </span>
                    )}
                  </span>
                </span>
              </span>
              <span className="theme-card-text">
                <span className="theme-card-name">{theme.name}</span>
                <span className="theme-card-desc">{theme.description ?? ""}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
