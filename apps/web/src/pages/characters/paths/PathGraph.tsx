// P6-6: a path as a chain: learned prerequisites, the quest, and the goal as a diamond. Every node carries its state
// in words under it. Screen readers get the same chain as a list; on a phone the list is all there is.
import { useId } from 'react';
import { useMedia } from '../../../hooks/useMedia';
import type { ChainNode } from './pathText';
import styles from './paths.module.css';

const GAP = 120;
const R = 22;
const TOP = 34;

function ChainList({ nodes, shown, label }: { nodes: readonly ChainNode[]; shown: boolean; label: string }) {
  return (
    <ol className={styles.chainList} data-shown={shown} aria-label={label}>
      {nodes.map(n => (
        <li key={n.id} className={styles.chainItem} data-kind={n.kind}>
          {n.label}: {n.state}
        </li>
      ))}
    </ol>
  );
}

export function PathGraph({ nodes, name }: { nodes: readonly ChainNode[]; name: string }) {
  const titleId = useId();
  const phone = useMedia('phone');
  const label = `The road to ${name}`;
  if (phone) return <ChainList nodes={nodes} shown label={label} />;
  const width = Math.max(nodes.length, 1) * GAP;
  return (
    <>
      <svg
        className={styles.graph}
        viewBox={`0 0 ${width} 110`}
        role="img"
        aria-labelledby={titleId}
        data-testid="path-graph"
      >
        <title id={titleId}>{`${label}: ${nodes.map(n => `${n.label}, ${n.state}`).join('; ')}`}</title>
        {nodes.slice(1).map((n, i) => (
          <line
            key={`edge-${n.id}`}
            className={styles.edge}
            x1={GAP / 2 + i * GAP + R}
            y1={TOP}
            x2={GAP / 2 + (i + 1) * GAP - R}
            y2={TOP}
          />
        ))}
        {nodes.map((n, i) => {
          const cx = GAP / 2 + i * GAP;
          return (
            <g key={n.id} data-kind={n.kind}>
              {n.kind === 'goal' ? (
                <polygon
                  className={styles.node}
                  data-kind={n.kind}
                  points={`${cx},${TOP - R - 3} ${cx + R + 3},${TOP} ${cx},${TOP + R + 3} ${cx - R - 3},${TOP}`}
                />
              ) : (
                <circle className={styles.node} data-kind={n.kind} cx={cx} cy={TOP} r={R} />
              )}
              <text className={styles.nodeMark} x={cx} y={TOP}>
                {n.mark}
              </text>
              <text className={styles.nodeLabel} x={cx} y={TOP + R + 18}>
                {n.label.length > 18 ? `${n.label.slice(0, 17)}…` : n.label}
              </text>
              <text className={styles.nodeState} x={cx} y={TOP + R + 33}>
                {n.state}
              </text>
            </g>
          );
        })}
      </svg>
      <ChainList nodes={nodes} shown={false} label={label} />
    </>
  );
}
