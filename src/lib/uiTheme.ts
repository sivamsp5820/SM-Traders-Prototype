export type UiThemeId =
  | 'swiss-ledger'
  | 'architectural'
  | 'nordic-industrial'
  | 'obsidian-executive'
  | 'satin-depth';

export type RowDensity = 'comfortable' | 'compact';

export interface UiThemeDefinition {
  id: UiThemeId;
  name: string;
  shortName: string;
  tagline: string;
  description: string;
  defaultDark: boolean;
  darkOnly?: boolean;
  displayFontLabel: string;
  bodyFontLabel: string;
  swatches: {
    canvas: string;
    surface: string;
    rail: string;
    accent: string;
    ink: string;
  };
  chartColors: {
    light: { sales: string; purchases: string; collections: string; grid: string; axis: string; tooltipBg: string; tooltipBorder: string; tooltipInk: string };
    dark: { sales: string; purchases: string; collections: string; grid: string; axis: string; tooltipBg: string; tooltipBorder: string; tooltipInk: string };
  };
}

export const UI_THEMES: UiThemeDefinition[] = [
  {
    id: 'swiss-ledger',
    name: 'Swiss Ledger',
    shortName: 'Swiss Ledger',
    tagline: 'Editorial financial authority',
    description: 'Warm alabaster canvas, Fraunces editorial headings, razor-thin hairline dividers, and deep forest emerald accents.',
    defaultDark: false,
    displayFontLabel: 'Fraunces',
    bodyFontLabel: 'Plus Jakarta Sans',
    swatches: {
      canvas: '#FAF9F6',
      surface: '#FFFFFF',
      rail: '#141B18',
      accent: '#1B5E4B',
      ink: '#161A18',
    },
    chartColors: {
      light: { sales: '#1B5E4B', purchases: '#8E9893', collections: '#B07D3C', grid: '#E8E4DC', axis: '#5C6460', tooltipBg: '#FFFFFF', tooltipBorder: '#DFDAD0', tooltipInk: '#161A18' },
      dark: { sales: '#34A885', purchases: '#64736D', collections: '#D9A75E', grid: '#242D29', axis: '#98A69F', tooltipBg: '#141A17', tooltipBorder: '#27322D', tooltipInk: '#F1EFEA' },
    },
  },
  {
    id: 'architectural',
    name: 'Soft Architectural',
    shortName: 'Architectural',
    tagline: 'Calm modern SaaS polish',
    description: 'Cool porcelain canvas, whisper-soft diffuse surface elevation, crisp geometric sans, and refined slate-indigo focus.',
    defaultDark: false,
    displayFontLabel: 'Plus Jakarta Sans',
    bodyFontLabel: 'Public Sans',
    swatches: {
      canvas: '#F6F7FB',
      surface: '#FFFFFF',
      rail: '#111521',
      accent: '#3B5BDB',
      ink: '#111625',
    },
    chartColors: {
      light: { sales: '#3B5BDB', purchases: '#94A3B8', collections: '#0F9D7A', grid: '#E5E8F0', axis: '#5A657A', tooltipBg: '#FFFFFF', tooltipBorder: '#E2E6F0', tooltipInk: '#111625' },
      dark: { sales: '#6C8CFF', purchases: '#55627A', collections: '#34D399', grid: '#222A3B', axis: '#95A2B8', tooltipBg: '#121724', tooltipBorder: '#263046', tooltipInk: '#EEF2FA' },
    },
  },
  {
    id: 'nordic-industrial',
    name: 'Warm Nordic Industrial',
    shortName: 'Nordic Craft',
    tagline: 'Manufacturing & trading precision',
    description: 'Warm stone neutral canvas, matte graphite rail, burnished terracotta-bronze accents, and structured blueprint tables.',
    defaultDark: false,
    displayFontLabel: 'DM Sans',
    bodyFontLabel: 'DM Sans',
    swatches: {
      canvas: '#F4F2EC',
      surface: '#FCFBF8',
      rail: '#1C1B19',
      accent: '#9A4D2A',
      ink: '#1E1C19',
    },
    chartColors: {
      light: { sales: '#9A4D2A', purchases: '#8E887E', collections: '#2D6A4F', grid: '#E3DED4', axis: '#635D55', tooltipBg: '#FCFBF8', tooltipBorder: '#DCD6CA', tooltipInk: '#1E1C19' },
      dark: { sales: '#D97B4E', purchases: '#767067', collections: '#52B788', grid: '#2D2A26', axis: '#A69F95', tooltipBg: '#191715', tooltipBorder: '#312E29', tooltipInk: '#F3F0EA' },
    },
  },
  {
    id: 'obsidian-executive',
    name: 'Obsidian Executive',
    shortName: 'Obsidian',
    tagline: 'Dark-first luxury command',
    description: 'Deep matte obsidian canvas, layered charcoal tonal depth, luminous ivory numerals, and restrained champagne-gold accents.',
    defaultDark: true,
    darkOnly: true,
    displayFontLabel: 'Manrope',
    bodyFontLabel: 'Public Sans',
    swatches: {
      canvas: '#090C10',
      surface: '#11161F',
      rail: '#07090D',
      accent: '#C9A96E',
      ink: '#F2EFE9',
    },
    chartColors: {
      light: { sales: '#C9A96E', purchases: '#5B6472', collections: '#38B28E', grid: '#202836', axis: '#8F9AA8', tooltipBg: '#121822', tooltipBorder: '#263042', tooltipInk: '#F2EFE9' },
      dark: { sales: '#C9A96E', purchases: '#5B6472', collections: '#38B28E', grid: '#202836', axis: '#8F9AA8', tooltipBg: '#121822', tooltipBorder: '#263042', tooltipInk: '#F2EFE9' },
    },
  },
  {
    id: 'satin-depth',
    name: 'Satin & Translucent Depth',
    shortName: 'Satin Depth',
    tagline: 'Airy frosted translucency',
    description: 'Soft frost canvas with translucent backdrop-blurred chrome, satin hover states, and deep jewel teal-sapphire accents.',
    defaultDark: false,
    displayFontLabel: 'Plus Jakarta Sans',
    bodyFontLabel: 'Public Sans',
    swatches: {
      canvas: '#F1F5F8',
      surface: 'rgba(255,255,255,0.88)',
      rail: '#0F1B26',
      accent: '#0E7490',
      ink: '#0F1A24',
    },
    chartColors: {
      light: { sales: '#0E7490', purchases: '#94A3B8', collections: '#059669', grid: '#DCE6EE', axis: '#52667A', tooltipBg: '#FFFFFF', tooltipBorder: '#D5E2EC', tooltipInk: '#0F1A24' },
      dark: { sales: '#22D3EE', purchases: '#64748B', collections: '#34D399', grid: '#1E2F3D', axis: '#8FA7BC', tooltipBg: '#101C26', tooltipBorder: '#223647', tooltipInk: '#EAF2F8' },
    },
  },
];

export const DEFAULT_UI_THEME: UiThemeId = 'swiss-ledger';
export const DEFAULT_ROW_DENSITY: RowDensity = 'comfortable';

export const THEME_STORAGE_KEY = 'sm-traders-ui-theme';
export const DARK_STORAGE_KEY = 'sm-traders-theme';
export const DENSITY_STORAGE_KEY = 'sm-traders-density';

export function isValidUiTheme(value: unknown): value is UiThemeId {
  return typeof value === 'string' && UI_THEMES.some((t) => t.id === value);
}

export function isValidRowDensity(value: unknown): value is RowDensity {
  return value === 'comfortable' || value === 'compact';
}

export function getThemeDefinition(id: UiThemeId): UiThemeDefinition {
  return UI_THEMES.find((t) => t.id === id) || UI_THEMES[0];
}

export function resolveEffectiveDarkMode(themeId: UiThemeId, preferredDark: boolean): boolean {
  const def = getThemeDefinition(themeId);
  if (def.darkOnly) return true;
  return preferredDark;
}

export interface ProgressMetric {
  percent: number;
  tone: 'accent' | 'success' | 'warning' | 'danger';
  label: string;
}

export function computeFulfillmentProgress(dispatched: number, total: number): ProgressMetric {
  if (!Number.isFinite(total) || total <= 0) {
    return { percent: 0, tone: 'warning', label: '0%' };
  }
  const safeDispatched = Math.max(0, Number.isFinite(dispatched) ? dispatched : 0);
  const raw = Math.round((safeDispatched / total) * 100);
  const percent = Math.max(0, Math.min(100, raw));
  const tone: ProgressMetric['tone'] =
    percent >= 100 ? 'success' : percent > 0 ? 'warning' : 'danger';
  return {
    percent,
    tone,
    label: `${percent}%`,
  };
}

export function computeCreditUtilization(outstanding: number, creditLimit: number): ProgressMetric {
  if (!Number.isFinite(creditLimit) || creditLimit <= 0) {
    return { percent: 0, tone: 'accent', label: 'No limit' };
  }
  const safeOut = Math.max(0, Number.isFinite(outstanding) ? outstanding : 0);
  const raw = Math.round((safeOut / creditLimit) * 100);
  const percent = Math.max(0, Math.min(100, raw));
  const tone: ProgressMetric['tone'] =
    raw >= 95 ? 'danger' : raw >= 75 ? 'warning' : 'accent';
  return {
    percent,
    tone,
    label: `${raw}%`,
  };
}

export interface SparklineGeometry {
  linePath: string;
  areaPath: string;
  lastPoint: { x: number; y: number } | null;
}

export function buildSparklinePaths(
  values: number[],
  width = 88,
  height = 24,
  padding = 2,
): SparklineGeometry {
  const clean = values.map((v) => (Number.isFinite(v) ? v : 0));
  if (clean.length === 0) {
    return { linePath: '', areaPath: '', lastPoint: null };
  }
  if (clean.length === 1) {
    const midY = Number((height / 2).toFixed(2));
    return {
      linePath: `M ${padding} ${midY} L ${width - padding} ${midY}`,
      areaPath: `M ${padding} ${height} L ${padding} ${midY} L ${width - padding} ${midY} L ${width - padding} ${height} Z`,
      lastPoint: { x: width - padding, y: midY },
    };
  }

  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const span = max - min || 1;
  const usableW = Math.max(1, width - padding * 2);
  const usableH = Math.max(1, height - padding * 2);

  const pts = clean.map((val, idx) => {
    const x = padding + (idx / (clean.length - 1)) * usableW;
    const normalized = (val - min) / span;
    const y = padding + (1 - normalized) * usableH;
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
  });

  const linePath = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const first = pts[0];
  const last = pts[pts.length - 1];
  const areaPath = `${linePath} L ${last.x} ${height} L ${first.x} ${height} Z`;

  return { linePath, areaPath, lastPoint: last };
}
