// Hairline street grid with one walked route: functional-looking texture, not an illustration.
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { useTokens } from './tokens';

const W = 320;
const H = 200;
const AVENUES = [20, 76, 132, 196, 252, 300];
const STREETS = [18, 62, 108, 150, 188];
const ROUTE = '76,188 76,108 196,108 196,62 252,62';

export function RouteMotif({ height = 200 }: { height?: number }) {
  const t = useTokens();
  return (
    <Svg width="100%" height={height} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice">
      {AVENUES.map((x) => (
        <Line key={`a${x}`} x1={x} y1={0} x2={x} y2={H} stroke={t['hairline-strong']} strokeWidth={1} />
      ))}
      {STREETS.map((y) => (
        <Line key={`s${y}`} x1={0} y1={y} x2={W} y2={y} stroke={t['hairline-strong']} strokeWidth={1} />
      ))}
      <Line x1={0} y1={176} x2={W} y2={30} stroke={t.hairline} strokeWidth={6} />
      <Polyline
        points={ROUTE}
        fill="none"
        stroke={t.route}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx={76} cy={188} r={10} fill={t.route} opacity={0.14} />
      <Circle cx={76} cy={188} r={4.5} fill={t.route} />
      <Circle cx={252} cy={62} r={4.5} fill={t.surface} stroke={t.accent} strokeWidth={2} />
    </Svg>
  );
}
