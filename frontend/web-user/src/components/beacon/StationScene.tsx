'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { Lock, RadioTower, Smartphone, Users } from 'lucide-react';
import { SCENE, hopProgressAt, nodeVisibleAt, timelineAt, type SimNode, type SimRun } from '@/beacon/beaconSim';

interface StationSceneProps {
  run: SimRun;
  time: number;
  cipherHex: string | null;
  showCipher: boolean;
  cancelled: boolean;
  label: string;
}

type Point = { x: number; y: number };

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function Stairs({ from, to, steps }: { from: Point; to: Point; steps: number }) {
  const points: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = lerp(from.x, to.x, i / steps);
    const y = lerp(from.y, to.y, i / steps);
    const nextX = i < steps ? lerp(from.x, to.x, (i + 1) / steps) : x;
    points.push(`${x},${y}`, `${nextX},${y}`);
  }
  return <polyline points={points.join(' ')} className="fill-none stroke-ink-3" strokeOpacity={0.55} strokeWidth={4} strokeLinejoin="round" />;
}

function Train() {
  return (
    <g>
      <rect x={600} y={556} width={380} height={46} rx={14} className="fill-surface stroke-ink-3" strokeOpacity={0.6} strokeWidth={2} />
      {[630, 690, 750, 810, 870, 930].map((x) => (
        <rect key={x} x={x} y={566} width={38} height={16} rx={4} className="fill-surface-muted stroke-ink-3" strokeOpacity={0.4} strokeWidth={1.5} />
      ))}
    </g>
  );
}

function Backdrop() {
  return (
    <g aria-hidden="true">
      <rect x={0} y={0} width={SCENE.width} height={SCENE.height} className="fill-surface-muted" />
      <rect x={0} y={0} width={SCENE.width} height={SCENE.signalY} className="fill-live" fillOpacity={0.07} />
      <rect x={0} y={0} width={SCENE.width} height={SCENE.streetY} className="fill-surface" fillOpacity={0.7} />
      <line x1={0} x2={SCENE.width} y1={SCENE.streetY} y2={SCENE.streetY} className="stroke-ink-3" strokeOpacity={0.6} strokeWidth={3} />
      <text x={24} y={40} className="fill-ink-2 font-mono text-[17px] tracking-widest">STREET</text>
      <text x={24} y={64} className="fill-live text-[15px] font-medium">Full signal</text>
      <line x1={0} x2={SCENE.width} y1={SCENE.signalY} y2={SCENE.signalY} className="stroke-ink-3" strokeDasharray="8 10" strokeWidth={2} />
      <text x={24} y={SCENE.signalY + 28} className="fill-ink-2 text-[17px]">Mobile signal ends here</text>
      <Stairs from={{ x: 690, y: SCENE.streetY }} to={{ x: 590, y: SCENE.concourseY }} steps={9} />
      <rect x={380} y={SCENE.concourseY} width={580} height={14} rx={5} className="fill-ink-3" fillOpacity={0.45} />
      <text x={790} y={SCENE.concourseY + 42} className="fill-ink-2 font-mono text-[17px] tracking-widest">CONCOURSE</text>
      <Stairs from={{ x: 440, y: SCENE.concourseY + 14 }} to={{ x: 330, y: SCENE.platformY }} steps={9} />
      <rect x={40} y={SCENE.platformY} width={520} height={16} rx={5} className="fill-ink-3" fillOpacity={0.45} />
      <text x={380} y={SCENE.platformY + 44} className="fill-ink-2 font-mono text-[17px] tracking-widest">PLATFORM 2</text>
      <line x1={0} x2={SCENE.width} y1={606} y2={606} className="stroke-ink-3" strokeOpacity={0.5} strokeWidth={3} />
      <line x1={0} x2={SCENE.width} y1={614} y2={614} className="stroke-ink-3" strokeOpacity={0.35} strokeWidth={3} />
      <Train />
    </g>
  );
}

function RelayNode({ node, visible, uplinkLit, onPath }: { node: SimNode; visible: boolean; uplinkLit: boolean; onPath: boolean }) {
  return (
    <motion.g
      initial={false}
      animate={{ opacity: visible ? 1 : 0, scale: visible ? 1 : 0.4 }}
      transition={{ type: 'spring', stiffness: 260, damping: 18 }}
      style={{ transformOrigin: `${node.x}px ${node.y}px` }}
    >
      {uplinkLit && <circle cx={node.x} cy={node.y} r={25} className="fill-none stroke-live" strokeWidth={3} />}
      <circle cx={node.x} cy={node.y} r={onPath ? 15 : 12} className="fill-accent" />
      <circle cx={node.x} cy={node.y} r={5} className="fill-surface" />
      {node.rssi !== null && (
        <text x={node.x} y={node.y + 36} textAnchor="middle" className="fill-ink-2 font-mono text-[15px]">
          {node.rssi} dBm
        </text>
      )}
      {node.online && (
        <text x={node.x} y={node.y - 32} textAnchor="middle" className={uplinkLit ? 'fill-live text-[17px] font-medium' : 'fill-ink-2 text-[17px]'}>
          {uplinkLit ? 'Uploader' : 'Has signal'}
        </text>
      )}
    </motion.g>
  );
}

export default function StationScene({ run, time, cipherHex, showCipher, cancelled, label }: StationSceneProps) {
  const reduce = useReducedMotion();
  const byId = new Map(run.nodes.map((n) => [n.id, n]));
  const state = timelineAt(run, time);
  const onPath = new Set(run.path);
  const broadcasting = !cancelled && state.deliveredAt === null;
  const phoneHops = run.hops.filter((h) => h.to !== 'tower' && h.to !== 'circle');
  const activePhoneHop = phoneHops.find((h) => time > h.depart && time < h.arrive) ?? phoneHops.filter((h) => time >= h.arrive).pop();
  const firstRelay = byId.get(run.path[1]);
  const tower = byId.get('tower') as SimNode;
  const circle = byId.get('circle') as SimNode;
  const sender = byId.get('sender') as SimNode;
  const towerLit = state.internetAt !== null && !cancelled;
  const delivered = state.deliveredAt !== null && !cancelled;
  const pillX = SCENE.width - 168;
  const summary = cancelled
    ? 'Cancelled. The alert was not sent.'
    : delivered
      ? `Delivered to your circle after ${run.hopCount} Bluetooth hops.`
      : state.relayed
        ? `Relayed ${state.relayed.hops} of ${run.hopCount} hops.`
        : 'Broadcasting from your phone.';

  return (
    <figure className="flex flex-col gap-3">
      <svg viewBox={`0 0 ${SCENE.width} ${SCENE.height}`} role="img" aria-label={`${label}. ${summary}`} className="h-auto w-full overflow-hidden rounded-medium border border-hairline">
        <defs>
          <filter id="beacon-glow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <Backdrop />

        {run.hops.map((hop) => {
          const p = hopProgressAt(hop, time);
          if (p <= 0 || (reduce && p < 1)) return null;
          const a = byId.get(hop.from) as SimNode;
          const b = byId.get(hop.to) as SimNode;
          const end = { x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p) };
          const online = hop.to === 'tower' || hop.to === 'circle';
          const tone = cancelled ? 'stroke-ink-3' : online ? 'stroke-live' : 'stroke-route';
          return (
            <g key={`${hop.from}-${hop.to}`}>
              <motion.line
                x1={a.x} y1={a.y} x2={end.x} y2={end.y}
                className={tone} strokeWidth={6} strokeLinecap="round" strokeDasharray="1 13"
                initial={reduce ? { opacity: 0 } : false} animate={{ opacity: 1 }}
              />
              {!reduce && p < 1 && !cancelled && (
                <circle cx={end.x} cy={end.y} r={10} className={online ? 'fill-live' : 'fill-route'} filter="url(#beacon-glow)" />
              )}
            </g>
          );
        })}

        {run.nodes.filter((n) => n.kind === 'bystander').map((n) => (
          <circle key={n.id} cx={n.x} cy={n.y} r={10} className="fill-surface stroke-ink-3" strokeWidth={2} />
        ))}

        {run.nodes.filter((n) => n.kind === 'relay').map((n) => (
          <RelayNode key={n.id} node={n} visible={nodeVisibleAt(run, n.id, time)} uplinkLit={n.online && towerLit} onPath={onPath.has(n.id)} />
        ))}

        {activePhoneHop && !cancelled && (() => {
          const a = byId.get(activePhoneHop.from) as SimNode;
          const b = byId.get(activePhoneHop.to) as SimNode;
          const p = hopProgressAt(activePhoneHop, time);
          const mid = { x: lerp(a.x, lerp(a.x, b.x, p), 0.5), y: lerp(a.y, lerp(a.y, b.y, p), 0.5) };
          return (
            <g transform={`translate(${mid.x - 18} ${mid.y - 18})`}>
              <title>Encrypted. Relays can&apos;t read this.</title>
              <rect width={36} height={36} rx={11} className="fill-surface stroke-route" strokeWidth={2} />
              <Lock x={8} y={8} width={20} height={20} className="text-route" />
            </g>
          );
        })()}

        <g>
          {broadcasting && !reduce && [0, 1, 2].map((i) => (
            <motion.circle
              key={i}
              cx={sender.x}
              cy={sender.y}
              className="fill-none stroke-anchor"
              strokeWidth={2.5}
              initial={{ r: 24, opacity: 0.5 }}
              animate={{ r: 190, opacity: 0 }}
              transition={{ duration: 2.8, repeat: Infinity, delay: i * 0.93, ease: 'easeOut' }}
            />
          ))}
          <circle cx={sender.x} cy={sender.y} r={24} className="fill-anchor" />
          <Smartphone x={sender.x - 12} y={sender.y - 12} width={24} height={24} className="text-anchor-ink" />
          <text x={sender.x - 36} y={sender.y - 4} textAnchor="end" className="fill-ink text-[20px] font-semibold">You</text>
          <text x={sender.x - 36} y={sender.y + 18} textAnchor="end" className="fill-ink-2 text-[15px]">{cancelled ? 'Cancelled' : 'No signal'}</text>
        </g>

        <g>
          <motion.circle
            cx={tower.x} cy={tower.y} r={36}
            className="fill-live"
            initial={false}
            animate={{ opacity: towerLit ? 0.18 : 0 }}
          />
          <RadioTower x={tower.x - 24} y={tower.y - 24} width={48} height={48} className={towerLit ? 'text-live' : 'text-ink-3'} />
        </g>

        <g>
          <rect x={pillX} y={circle.y - 26} width={156} height={52} rx={26}
            className={delivered ? 'fill-surface stroke-live' : 'fill-surface stroke-hairline-strong'} strokeWidth={delivered ? 3 : 2} />
          <Users x={pillX + 16} y={circle.y - 12} width={24} height={24} className={delivered ? 'text-live' : 'text-ink-3'} />
          <text x={pillX + 48} y={circle.y + 7} className={delivered ? 'fill-ink text-[19px] font-semibold' : 'fill-ink-2 text-[19px]'}>Your circle</text>
        </g>

        {showCipher && cipherHex && firstRelay && (() => {
          const x = Math.min(firstRelay.x + 24, SCENE.width - 412);
          const y = Math.max(firstRelay.y - 190, SCENE.signalY + 40);
          const lines = cipherHex.split(' ').reduce<string[][]>((rows, byte, i) => {
            if (i % 12 === 0) rows.push([]);
            rows[rows.length - 1].push(byte);
            return rows;
          }, []).slice(0, 3);
          return (
            <motion.g initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
              <rect x={x} y={y} width={396} height={150} rx={16} className="fill-surface stroke-route" strokeWidth={2} />
              <text x={x + 20} y={y + 32} className="fill-route text-[15px] font-semibold tracking-[0.06em]">WHAT THIS RELAY SEES</text>
              {lines.map((row, i) => (
                <text key={i} x={x + 20} y={y + 62 + i * 22} className="fill-ink font-mono text-[15px]">{row.join(' ')}</text>
              ))}
              <text x={x + 20} y={y + 134} className="fill-ink-2 text-[15px]">Sealed for SilentSignal&apos;s server only</text>
            </motion.g>
          );
        })()}
      </svg>
      <figcaption className="flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-ink-2">
        <span className="flex items-center gap-2"><span className="size-3 rounded-full bg-anchor" />Your phone</span>
        <span className="flex items-center gap-2"><span className="size-3 rounded-full bg-accent" />SilentSignal helper</span>
        <span className="flex items-center gap-2"><span className="size-3 rounded-full border-2 border-ink-3" />Phone without SilentSignal</span>
        <span className="flex items-center gap-2"><span className="h-1 w-5 rounded-full bg-route" />Encrypted packet</span>
        <span className="flex items-center gap-2"><span className="h-1 w-5 rounded-full bg-live" />Over the internet</span>
      </figcaption>
    </figure>
  );
}
