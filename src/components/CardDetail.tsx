import type { SetData, Slot } from '../data/types';
import type { SetCollection } from '../store/types';
import { Modal } from './Modal';
import { CopiesEditor } from './CopiesEditor';

export function CardDetail({ setId, sc, slot, onClose }: { setId: string; data: SetData; sc: SetCollection; slot: Slot; onClose: () => void }) {
  return (
    <Modal title={`#${slot.localId} ${slot.name}`} onClose={onClose} wide>
      <div className="detail">
        <div className="detail-img">{slot.image && <img src={slot.image.replace('/low.webp', '/high.webp')} alt={slot.name} />}</div>
        <div className="detail-body">
          <div className="muted small" style={{ marginBottom: 8 }}>{slot.variantLabel} · {slot.rarity}</div>
          <h3 style={{ marginBottom: 8 }}>Your copies</h3>
          <CopiesEditor setId={setId} sc={sc} slot={slot} />
        </div>
      </div>
    </Modal>
  );
}
