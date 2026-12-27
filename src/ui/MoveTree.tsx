import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import type { BranchStatus } from '../core/branches';
import type { MoveSource } from '../core/types';
import { useApp } from './app';
import type { Key } from '../i18n';
import type { OpeningTree } from '../core/types';
import { branchIsOpen, branchMark, linesBelow, nextSelection, variationIds } from '../core/treeView';
import { pathTo } from '../core/tree';
import type { MoveMark, TreeKey } from '../core/treeView';
import { Move, Moves } from './SanText';
import { tip, tipOff } from './tip';

/** What the tree draws of a move: the builder's tree and the stored opening both have these. */
export interface TreeMove {
  id: number;
  san: string;
  ply: number;
  isUserMove: boolean;
  children: number[];
  source?: MoveSource;
}

export interface MoveTreeProps<N extends TreeMove> {
  tree: { nodes: readonly N[] };
  /** The node whose moves are shown (0 = the start of the tree). */
  id: number;
  /** Name of the tree for screen readers. */
  label: string;
  /** The controls after a move. */
  renderRow?: (n: N) => ReactNode;
  /** Folding: a branch shows its moves only when its id is in `open`. Without it every branch is shown. */
  fold?: { open: ReadonlySet<number>; onToggle: (id: number) => void };
  /** The move that is shown on the board. */
  selected?: number;
  /** Makes the moves clickable: a click (or Enter) on a move calls it. */
  onSelect?: (id: number) => void;
  /** Status of a move (learned, new, set aside): shown after the move, and it says whose move it is. */
  status?: (n: N) => BranchStatus | undefined;
}

export const moveLabel = (n: TreeMove) => (n.ply % 2 === 1 ? `${(n.ply + 1) / 2}. ${n.san}` : `${n.ply / 2}…${n.san}`);

const STATUS_KEY: Record<BranchStatus, Key> = { parked: 'treeParked', learned: 'treeLearned', new: 'treeNew' };

interface Ctx<N extends TreeMove> {
  props: MoveTreeProps<N>;
  root: RefObject<HTMLUListElement | null>;
  /** The item that holds the one tab stop of the tree (the last one that had focus). */
  focus?: number;
  setFocus: (id: number) => void;
}

/**
 * A tree of moves that can be walked with the keyboard (ARIA tree pattern): Up and Down move between the moves on
 * screen, Right opens a branch (or steps into it), Left closes it (or steps back to the move above), Enter selects.
 * Used for the build preview and for the repertoire tree on the opening page.
 */
export function MoveTree<N extends TreeMove>(props: MoveTreeProps<N>) {
  const { tree, id } = props;
  const root = useRef<HTMLUListElement>(null);
  const [focus, setFocus] = useState<number>();
  if (tree.nodes[id]!.children.length === 0) return null;
  const ctx: Ctx<N> = { props, root, focus, setFocus };
  return <TreeList tree={tree} id={id} ctx={ctx} depth={0} />;
}

function TreeList<N extends TreeMove>({ tree, id, ctx, depth }: { tree: { nodes: readonly N[] }; id: number; ctx: Ctx<N>; depth: number }) {
  const node = tree.nodes[id]!;
  return (
    <ul className="build-tree" role={depth === 0 ? 'tree' : 'group'} aria-label={depth === 0 ? ctx.props.label : undefined} ref={depth === 0 ? ctx.root : undefined}>
      {node.children.map((cid, i) => (
        <TreeItem key={cid} tree={tree} cid={cid} ctx={ctx} depth={depth} first={depth === 0 && i === 0} />
      ))}
    </ul>
  );
}

function TreeItem<N extends TreeMove>({ tree, cid, ctx, depth, first }: { tree: { nodes: readonly N[] }; cid: number; ctx: Ctx<N>; depth: number; first: boolean }) {
  const { t } = useApp();
  const { props } = ctx;
  const c = tree.nodes[cid]!;
  const hasKids = c.children.length > 0;
  const folding = props.fold !== undefined;
  const open = !props.fold || props.fold.open.has(c.id);
  const status = props.status?.(c);
  const selected = props.selected === c.id;
  // the tab stop: the item that had focus, else the first move of the tree
  const tabStop = ctx.focus === undefined ? first : ctx.focus === c.id;

  const onKey = (e: KeyboardEvent<HTMLLIElement>) => {
    if (e.target !== e.currentTarget) return; // keys typed in a button of the row are the button's
    const items = Array.from(ctx.root.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? []);
    const i = items.indexOf(e.currentTarget);
    const go = (el: HTMLElement | undefined) => {
      if (!el) return;
      e.preventDefault();
      el.focus();
    };
    switch (e.key) {
      case 'ArrowDown':
        return go(items[i + 1]);
      case 'ArrowUp':
        return go(items[i - 1]);
      case 'Home':
        return go(items[0]);
      case 'End':
        return go(items.at(-1));
      case 'ArrowRight':
        if (!hasKids) return;
        e.preventDefault();
        if (folding && !open) props.fold!.onToggle(c.id);
        else go(items[i + 1]); // open: the first move below is the next item
        return;
      case 'ArrowLeft':
        e.preventDefault();
        if (folding && hasKids && open) props.fold!.onToggle(c.id);
        else go(e.currentTarget.parentElement?.closest<HTMLElement>('[role="treeitem"]') ?? undefined);
        return;
      case 'Enter':
      case ' ':
        if (props.onSelect) {
          e.preventDefault();
          props.onSelect(c.id);
        }
        return;
    }
  };

  const who = props.status && (c.isUserMove ? t('treeMine') : t('treeOpp'));
  return (
    <li
      role="treeitem"
      aria-level={depth + 1}
      aria-expanded={folding && hasKids ? open : undefined}
      aria-selected={props.onSelect ? selected : undefined}
      tabIndex={tabStop ? 0 : -1}
      className={`tree-item${status === 'parked' ? ' parked' : ''}${selected ? ' selected' : ''}`}
      data-testid="tree-node"
      data-user={c.isUserMove}
      data-san={c.san}
      data-status={status}
      data-selected={selected || undefined}
      onFocus={(e) => {
        if (e.target === e.currentTarget) ctx.setFocus(c.id);
      }}
      onKeyDown={onKey}
    >
      <div className="tree-row">
        {folding && hasKids && (
          <button
            type="button"
            tabIndex={-1}
            className="tree-fold"
            onClick={() => props.fold!.onToggle(c.id)}
            aria-label={open ? t('treeCollapse') : t('treeExpand')}
            data-testid="tree-fold"
            {...tip(open ? t('treeCollapse') : t('treeExpand'))}>
            {open ? '▾' : '▸'}
          </button>
        )}
        {props.onSelect ? (
          <button
            type="button"
            tabIndex={-1}
            className={`tree-move tree-select ${c.isUserMove ? 'mine' : ''}`}
            onClick={() => props.onSelect!(c.id)}
            data-testid="tree-select"
          >
            <Moves text={moveLabel(c)} />
          </button>
        ) : (
          <span className={`tree-move ${c.isUserMove ? 'mine' : ''}`}><Moves text={moveLabel(c)} /></span>
        )}
        {who && <span className={`pill tree-who ${c.isUserMove ? 'mine' : ''}`}>{who}</span>}
        {status && (
          <span className={`pill tree-status s-${status}`} data-testid="tree-status">
            {t(STATUS_KEY[status])}
          </span>
        )}
        {props.renderRow?.(c)}
      </div>
      {hasKids && open && <TreeList tree={tree} id={c.id} ctx={ctx} depth={depth + 1} />}
    </li>
  );
}

const MARK_KEY: Record<MoveMark, Key> = { new: 'treeNew', learning: 'treeLearning', stuck: 'treeStuck', known: 'treeKnown', parked: 'treeParked' };
const KEYS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

export interface NotationTreeProps {
  tree: OpeningTree;
  /** The move that is selected and shown on the board (0 = none, the start). */
  selected: number;
  onSelect: (id: number) => void;
  /**
   * The side branches the reader has opened. The way from the start to the selected move is always open, and every
   * other branch is folded to one short row: "+", its first move, how many lines it has, and its status.
   */
  open: ReadonlySet<number>;
  onToggle: (id: number) => void;
  /** The mark of a move, or undefined for the opponent's moves. */
  mark: (id: number) => MoveMark | undefined;
  /** Name of the tree for screen readers. */
  label: string;
  testId?: string;
  /**
   * A menu for a move. With it the selected move has a "⋯" button, a right click on any move selects it and asks for
   * the menu, and so do Shift+F10 and the menu key.
   */
  menu?: { label: string; openFor: number | undefined; onOpen: (id: number) => void };
  /** Delete or Backspace on the selected move. */
  onDelete?: (id: number) => void;
  /** A few words about a move, shown when the pointer or the focus is on it. */
  hint?: (id: number) => string | undefined;
  /** Something the user's own games say about a move: a "!" with these words. */
  flag?: (id: number) => string | undefined;
}

interface NtCtx {
  props: NotationTreeProps;
  tree: OpeningTree;
  /** The moves from the start to the selected move. */
  way: ReadonlySet<number>;
  select: (id: number, how: 'click' | 'key') => void;
}

/**
 * The repertoire in the notation of a study: the main line as running text, and every other branch indented under the
 * move it leaves. A move is a button; the arrow keys walk the line (left and right) and the branches (up and down).
 * Only the move and a small dot for its status: no pills and no links in the rows.
 */
export function NotationTree(props: NotationTreeProps) {
  const { tree, selected } = props;
  const root = useRef<HTMLDivElement>(null);
  const way = useMemo(() => new Set(pathTo(tree, selected)), [tree, selected]);
  /** Set when the selection is changed with the keys: the new move gets focus. */
  const moved = useRef<'click' | 'key' | undefined>(undefined);
  // every time the selected move changes it is scrolled to the middle of the tree's own box (the page does not scroll)
  useEffect(() => {
    const how = moved.current;
    moved.current = undefined;
    const box = root.current;
    const el = box?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!box || !el) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - box.clientHeight / 2 + el.offsetHeight / 2;
    box.scrollTo({ top: Math.max(0, top), behavior: reduced ? 'auto' : 'smooth' });
    if (how === 'key') el.focus({ preventScroll: true });
  }, [selected]);

  const select = (id: number, how: 'click' | 'key') => {
    moved.current = how;
    props.onSelect(id);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const menuKey = e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey);
    const deleteKey = e.key === 'Delete' || e.key === 'Backspace';
    if (selected !== 0 && ((menuKey && props.menu) || (deleteKey && props.onDelete))) {
      e.preventDefault();
      e.stopPropagation();
      if (menuKey) props.menu!.onOpen(selected);
      else props.onDelete!(selected);
      return;
    }
    if (!KEYS.includes(e.key)) return;
    const next = nextSelection(tree, selected, e.key as TreeKey);
    if (next === undefined) return;
    e.preventDefault();
    select(next, 'key');
  };

  return (
    <div ref={root} role="tree" aria-label={props.label} className="notation-tree" data-testid={props.testId ?? 'notation-tree'} onKeyDown={onKey}>
      <Chain ctx={{ props, tree, way, select }} id={0} />
    </div>
  );
}

/** The moves below `id` as one line: the main continuation inline; the other branches sit between, as blocks. */
function Chain({ ctx, id }: { ctx: NtCtx; id: number }) {
  const out: ReactNode[] = [];
  let cur = id;
  let afterBreak = false; // the first move after a block of branches (or at the start) is numbered again
  for (let kids = ctx.tree.nodes[cur]!.children; kids.length > 0; kids = ctx.tree.nodes[cur]!.children) {
    const [main, ...alts] = kids as [number, ...number[]];
    for (const alt of alts) out.push(<Variation key={`v${alt}`} ctx={ctx} id={alt} />);
    if (alts.length > 0) afterBreak = true;
    const node = ctx.tree.nodes[main]!;
    out.push(<Token key={`t${main}`} ctx={ctx} id={main} numbered={node.ply % 2 === 1 || afterBreak} />);
    afterBreak = false;
    cur = main;
  }
  return <>{out}</>;
}

/**
 * One branch beside the main line. Open (on the way to the selected move, or opened by the reader): "−", its first move
 * and the moves below it. Folded: one short row with "+", its first move, how many lines it has and its status.
 */
function Variation({ ctx, id }: { ctx: NtCtx; id: number }) {
  const { t } = useApp();
  const open = branchIsOpen(id, ctx.way, ctx.props.open);
  const onWay = ctx.way.has(id);
  const lines = linesBelow(ctx.tree, id);
  const status = open ? undefined : branchMark(ctx.tree, id, ctx.props.mark);
  const label = open ? t('treeCollapse') : t('treeExpand');
  return (
    <div className={`nt-var${open ? '' : ' folded'}${status === 'parked' ? ' parked' : ''}`} data-testid="nt-var" data-open={open} data-lines={lines}>
      <button
        type="button"
        tabIndex={-1}
        className="nt-fold"
        onClick={() => ctx.props.onToggle(id)}
        {...tipOff(onWay, t('tipOnWay'), label)} // the way to the selected move stays open
        aria-expanded={open}
        aria-label={label}
        data-testid="nt-fold"
      >
        {open ? '−' : '+'}
      </button>
      <Token ctx={ctx} id={id} numbered plain={!open} />
      {open ? (
        <Chain ctx={ctx} id={id} />
      ) : (
        <>
          <span className="nt-count muted" data-testid="nt-count">{`(${lines})`}</span>
          {status && <span className={`nt-dot s-${status}`} aria-hidden data-testid="nt-branch-status" data-status={status} />}
          {status && <span className="sr-only"> {t(MARK_KEY[status])}</span>}
        </>
      )}
    </div>
  );
}

/** "Collapse all" and "Expand all" for a tree: collapsing keeps the way to the selected move open. */
export function TreeFoldButtons({ tree, onChange }: { tree: OpeningTree; onChange: (open: Set<number>) => void }) {
  const { t } = useApp();
  return (
    <span className="tree-fold-buttons">
      <button type="button" className="btn ghost small" onClick={() => onChange(new Set())} data-testid="tree-collapse-all">
        {t('treeCollapseAll')}
      </button>
      <button type="button" className="btn ghost small" onClick={() => onChange(new Set(variationIds(tree)))} data-testid="tree-expand-all">
        {t('treeExpandAll')}
      </button>
    </span>
  );
}

function Token({ ctx, id, numbered = false, plain = false }: { ctx: NtCtx; id: number; numbered?: boolean; plain?: boolean }) {
  const { t } = useApp();
  const { tree, props, select } = ctx;
  const n = tree.nodes[id]!;
  const mark = props.mark(id);
  const selected = props.selected === id;
  const number = n.ply % 2 === 1 ? `${(n.ply + 1) / 2}.` : `${n.ply / 2}…`;
  const button = (
    <button
      type="button"
      role="treeitem"
      aria-selected={selected}
      tabIndex={selected ? 0 : -1}
      className={`nt-move${n.isUserMove ? ' mine' : ' theirs'}${mark ? ` s-${mark}` : ''}${selected ? ' selected' : ''}`}
      data-node={id}
      data-san={n.san}
      data-testid="nt-move"
      data-status={mark}
      data-user={n.isUserMove}
      data-selected={selected || undefined}
      onClick={() => select(id, 'click')}
      {...((props.hint?.(id) ?? props.flag?.(id)) ? tip((props.hint?.(id) ?? props.flag?.(id))!) : {})}
      onContextMenu={
        props.menu &&
        ((e) => {
          e.preventDefault();
          select(id, 'click');
          props.menu!.onOpen(id);
        })
      }
    >
      {numbered && <span className="nt-num">{number}</span>}
      <span className="nt-san">
        <Move san={n.san} />
      </span>
      {mark && !plain && <span className={`nt-dot s-${mark}`} aria-hidden />}
      {mark && !plain && <span className="sr-only"> {t(MARK_KEY[mark])}</span>}
      {!plain && props.flag?.(id) && (
        <>
          <span className="nt-flag" aria-hidden data-testid="tree-flag">!</span>
          <span className="sr-only"> {props.flag(id)}</span>
        </>
      )}
    </button>
  );
  if (!props.menu) return button;
  // every move has the wrapper, selected or not: a move that is selected stays the same element and keeps the focus
  return (
    <span className="nt-with-menu">
      {button}
      {selected && <button
        type="button"
        tabIndex={-1}
        className="nt-menu"
        aria-haspopup="menu"
        aria-expanded={props.menu.openFor === id}
        aria-label={props.menu.label}
        onClick={() => props.menu!.onOpen(id)}
        data-menu-trigger
        data-testid="nt-menu"
        {...tip(props.menu.label)}>
        ⋯
      </button>}
    </span>
  );
}
