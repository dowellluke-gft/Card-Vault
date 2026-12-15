import type { Slot } from '../data/types';
import { celebrateOwned, originFromEvent } from '../lib/celebration';
import { confirmChange } from '../lib/confirm';
import { applyExtraToCopy, setCondition, setExtras, setOwned } from '../store/collection';
import type { ActivityCardMeta } from '../store/activity';
import { CONDITION_NAMES, CONDITIONS, type Condition, type SetCollection } from '../store/types';

/** Checkbox per copy (+ condition), and spare "extras" for one card. */
export function CopiesEditor({ setId, setName, sc, slot }: { setId: string; setName?: string; sc: SetCollection; slot: Slot }) {
  const extras = sc.extras[slot.key] ?? 0;
  const missingIn = sc.copies.filter((c) => !sc.owned[c.id]?.[slot.key]);
  const meta: ActivityCardMeta = {
    setName: setName ?? setId,
    cardName: slot.name,
    localId: slot.localId,
    variantLabel: slot.variantLabel,
    rarity: slot.rarity,
    price: slot.price,
  };
  return (
    <div>
      {sc.copies.map((c) => {
        const entry = sc.owned[c.id]?.[slot.key];
        const id = `own-${c.id}`;
        return (
          <div key={c.id} className="check-row">
            <input
              id={id}
              type="checkbox"
              checked={!!entry}
              onChange={async (e) => {
                const add = e.target.checked;
                const origin = originFromEvent(e);
                const ok = await confirmChange(
                  add
                    ? { title: 'Add this card?', message: `Add #${slot.localId} ${slot.name} (${slot.variantLabel}) to ${c.name}? It will be marked Near Mint.`, confirmLabel: 'Add card' }
                    : { title: 'Remove this card?', message: `Remove #${slot.localId} ${slot.name} (${slot.variantLabel}) from ${c.name}?`, confirmLabel: 'Remove', danger: true },
                );
                if (!ok) return;
                setOwned(setId, c.id, slot.key, add, meta);
                if (add) celebrateOwned({ price: slot.price, origin });
              }}
            />
            <label htmlFor={id}>{c.name}</label>
            <select
              className="select"
              aria-label={`Condition in ${c.name}`}
              disabled={!entry}
              value={entry?.c ?? 'NM'}
              onChange={(e) => setCondition(setId, c.id, slot.key, (e.target.value || undefined) as Condition | undefined, meta)}
            >
              {CONDITIONS.map((k) => (
                <option key={k} value={k}>{k} – {CONDITION_NAMES[k]}</option>
              ))}
            </select>
          </div>
        );
      })}
      <div className="check-row" style={{ background: '#faf9f6' }}>
        <label htmlFor="extras" style={{ flex: 1 }}>
          Bulk / extras <span className="muted small">(spare binder copies beyond the ones above)</span>
        </label>
        <button className="btn small" aria-label="One fewer extra" onClick={() => setExtras(setId, slot.key, extras - 1, meta)} disabled={!extras}>−</button>
        <input
          id="extras"
          className="input"
          style={{ width: 56, textAlign: 'center' }}
          inputMode="numeric"
          value={extras}
          onChange={(e) => setExtras(setId, slot.key, Number(e.target.value.replace(/\D/g, '')), meta)}
        />
        <button className="btn small" aria-label="One more extra" onClick={() => setExtras(setId, slot.key, extras + 1, meta)}>+</button>
      </div>
      {extras > 0 && missingIn.length > 0 && (
        <div className="suggest">
          💡 You have {extras} spare {extras === 1 ? 'copy' : 'copies'} of this card and{' '}
          {missingIn.map((c) => c.name).join(', ')} {missingIn.length === 1 ? 'is' : 'are'} missing it.
          <div className="row" style={{ marginTop: 6 }}>
            {missingIn.slice(0, extras).map((c) => (
              <button
                key={c.id}
                className="btn small accent"
                onClick={async (e) => {
                  const origin = originFromEvent(e);
                  if (await confirmChange({ title: 'Move an extra?', message: `Move one spare #${slot.localId} ${slot.name} into ${c.name}?`, confirmLabel: 'Move it' })) {
                    applyExtraToCopy(setId, slot.key, c.id, meta);
                    celebrateOwned({ price: slot.price, origin });
                  }
                }}
              >
                Move an extra into {c.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
