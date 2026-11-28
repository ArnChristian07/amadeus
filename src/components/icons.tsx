import Svg, { Circle, Path, Rect } from 'react-native-svg';

type P = { size?: number; color?: string; width?: number };

const base = (size: number, color: string, width: number) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: color,
  strokeWidth: width,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
});

export const IconBack = ({ size = 18, color = '#C9CED5', width = 1.6 }: P) => (
  <Svg {...base(size, color, width)}>
    <Path d="M15 6l-6 6 6 6" />
  </Svg>
);

export const IconChevron = ({ size = 16, color = '#5A616B', width = 1.6 }: P) => (
  <Svg {...base(size, color, width)}>
    <Path d="M9 6l6 6-6 6" />
  </Svg>
);

export const IconMic = ({ size = 26, color = '#F0A324', width = 1.6 }: P) => (
  <Svg {...base(size, color, width)}>
    <Rect x={9} y={3} width={6} height={11} rx={3} />
    <Path d="M5 11a7 7 0 0 0 14 0" />
    <Path d="M12 18v3" />
  </Svg>
);

export const IconSend = ({ size = 18, color = '#F0A324', width = 1.6 }: P) => (
  <Svg {...base(size, color, width)}>
    <Path d="M4 12h15M13 6l6 6-6 6" />
  </Svg>
);

export const IconLog = ({ size = 18, color = '#C9CED5', width = 1.6 }: P) => (
  <Svg {...base(size, color, width)}>
    <Path d="M4 6h16M4 12h16M4 18h10" />
  </Svg>
);

export const IconKeyboard = ({ size = 20, color = '#C9CED5', width = 1.5 }: P) => (
  <Svg {...base(size, color, width)}>
    <Rect x={2.5} y={6} width={19} height={12} rx={1} />
    <Path d="M6 10h1M9.5 10h1M13 10h1M16.5 10h1M8 14h8" />
  </Svg>
);

export const IconHangup = ({ size = 20, color = '#C9CED5', width = 1.5 }: P) => (
  <Svg {...base(size, color, width)}>
    <Path d="M3 14c5-4.5 13-4.5 18 0l-2 3-3.5-1.2v-2.6c-2.3-.8-4.7-.8-7 0v2.6L5 17z" />
  </Svg>
);

export const IconCall = ({ size = 18, color = '#8A919B', width = 1.5 }: P) => (
  <Svg {...base(size, color, width)}>
    <Rect x={3} y={6} width={13} height={12} rx={1} />
    <Path d="M16 10l5-3v10l-5-3" />
  </Svg>
);

export const IconMemory = ({ size = 18, color = '#8A919B', width = 1.5 }: P) => (
  <Svg {...base(size, color, width)}>
    <Rect x={5} y={5} width={14} height={14} rx={1} />
    <Path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" />
  </Svg>
);

export const IconConfig = ({ size = 18, color = '#8A919B', width = 1.5 }: P) => (
  <Svg {...base(size, color, width)}>
    <Path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <Circle cx={16} cy={7} r={2} />
    <Circle cx={10} cy={17} r={2} />
  </Svg>
);

export const IconTrash = ({ size = 16, color = '#E6E8EB', width = 1.6 }: P) => (
  <Svg {...base(size, color, width)}>
    <Path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
  </Svg>
);

export const IconEdit = ({ size = 16, color = '#F0A324', width = 1.6 }: P) => (
  <Svg {...base(size, color, width)}>
    <Path d="M4 20h4L19 9l-4-4L4 16z" />
  </Svg>
);
