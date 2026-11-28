/**
 * Raw design-token values for places that need a JS value rather than a class
 * (SVG fills/strokes, TextInput placeholder/selection colours, navigator options, gradients).
 * Styling uses the Tailwind theme in src/global.css — keep the two in sync.
 */
export const C = {
  accent: '#F0A324',
  accentHover: '#FFB843',
  accentLine: 'rgba(240,163,36,0.55)',
  bg: '#07080A',
  bgRaise: '#14171C',
  surface: '#0E1014',
  surfaceBar: '#0A0B0E',
  surfacePanel: '#0B0D10',
  bubbleUser: '#171A20',
  line: '#262B33',
  lineStrong: '#3A4049',
  divider: '#1B1F25',
  rowDivider: '#15181D',
  text: '#E6E8EB',
  text2: '#A9AFB8',
  text3: '#8A919B',
  textMuted: '#C9CED5',
  disabled: '#5A616B',
  /** Blue light streams that converge on Amadeus while she is thinking. */
  think: '#4FA8FF',
  thinkCore: '#CFE8FF',
} as const;

export const accentA = (a: number) => `rgba(240,163,36,${a})`;
