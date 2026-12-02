import type { SetData } from '../data/types';
import { setBinderOrder, setGroupOrder, setGroupVisible } from '../store/collection';
import { backGroups } from '../store/binderSlots';
import type { BinderOrder, SetCollection } from '../store/types';
import { Modal } from './Modal';

/** Reorder the groups that come after the main set (subsets, promo lists, cards you added). */
export function BackOfBinderModal({
  setId,
  data,
  sc,
  order,
  onClose,
}: {
  setId: string;
  data: SetData;
  sc: SetCollection;
  order: BinderOrder;
  onClose: () => void;
}) {
  const groups = backGroups(data, sc);
  const move = (i: number, d: number) => {
    const ids = groups.map((g) => g.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setGroupOrder(setId, ids);
  };
  return (
    <Modal title="Back of the binder" onClose={onClose}>
      <p className="muted small" style={{ marginTop: 0 }}>
        The main set always comes first. Tick the groups you collect and put them in the same order as the pages in your real binder — the
        pockets re-flow to match. Unticked groups leave the binder and your totals; anything you marked in them is kept.
      </p>
      {order === 'section' && (
        <div className="suggest" style={{ marginBottom: 10 }}>
          This order applies when the binder is set to <b>card by card</b>.{' '}
          <button className="btn small" onClick={() => setBinderOrder('card')}>Switch to card by card</button>
        </div>
      )}
      <ol className="group-list">
        <li className="group-row fixed">
          <span className="group-pos">1</span>
          <span className="group-name">{data.name} — main set</span>
          <span className="muted small">always first</span>
        </li>
        {groups.map((g, i) => (
          <li key={g.id} className={`group-row ${g.shown ? '' : 'off'}`}>
            <input
              type="checkbox"
              className="group-check"
              checked={g.shown}
              aria-label={`Include ${g.label} in the binder`}
              onChange={(e) => setGroupVisible(setId, g.id, e.target.checked)}
            />
            <span className="group-name">
              {g.label} <span className="muted small">· {g.count} {g.count === 1 ? 'pocket' : 'pockets'}{g.shown ? '' : ' · not in binder'}</span>
            </span>
            <button className="btn small" aria-label={`Move ${g.label} up`} disabled={i === 0} onClick={() => move(i, -1)}>▲</button>
            <button className="btn small" aria-label={`Move ${g.label} down`} disabled={i === groups.length - 1} onClick={() => move(i, 1)}>▼</button>
          </li>
        ))}
      </ol>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn small ghost" onClick={() => setGroupOrder(setId, [])} disabled={!sc.groupOrder?.length}>Reset to default order</button>
        <div className="spacer" />
        <button className="btn primary" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}
