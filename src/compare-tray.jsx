// One comparison tray for the whole site.
//
// AUDIT-2026-12-12-QA-GROWTH.md §4.2 item 7: the inventory and the machinery
// catalogue each had a floating tray plus a modal, and the China cars catalogue
// had neither — it rendered a table inside the page, three cars wide, with no
// way to close it except clearing it. The owner's standing rule is that the page
// he already likes is the standard, so this module is that tray and that modal,
// written once, with the one rule the three lanes must share: four is the most
// anything can be compared, and a fifth pick is *told* so rather than silently
// ignored.
//
// The ladder stays the same everywhere:
//   card chip  →  floating tray ("2 selected" + Compare + close)
//              →  modal, one column per car, one row per spec, Remove per car
//              →  a quotation CTA that asks about the best match.
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, X } from 'lucide-react';

/** Four columns is the most a phone can scroll without losing the first one. */
export const COMPARE_MAX = 4;

/**
 * The one place the cap is applied.
 * Returns `{ list, rejected }`: `rejected` is true when the pick was refused
 * because the tray was already full, so the caller can say so instead of
 * leaving the visitor clicking a chip that does nothing.
 */
export function toggleCompare(list, ref, max = COMPARE_MAX) {
  const cur = Array.isArray(list) ? list : [];
  if (cur.includes(ref)) return { list: cur.filter(r => r !== ref), rejected: false };
  if (cur.length >= max) return { list: cur, rejected: true };
  return { list: [...cur, ref], rejected: false };
}

const defaultName = item => String(item?.name || item?.title || item?.ref || '');
const defaultImage = item => item?.image || (Array.isArray(item?.images) ? item.images[0] : '') || '';

/**
 * The floating tray. Rendered into document.body so a page-level
 * `overflow:hidden` cannot clip it, exactly as the inventory tray is.
 */
export function CompareTray({
  items = [], full = false, nameOf = defaultName, imageOf = defaultImage,
  onOpen, onClear, onCompare, label = 'selected'
}) {
  const n = items.length;
  if (!n) return null;
  // At the cap the tray says so before the next chip is clicked, so a refused
  // fifth pick is explained rather than feeling broken.
  const atFull = full || n >= COMPARE_MAX;
  return createPortal(
    <div className="cmp-tray" role="region" aria-label="Comparison tray">
      <span className="cmp-tray-cars">
        {items.map((it, i) => {
          const src = imageOf(it);
          const name = nameOf(it);
          return src
            ? <img key={it?.ref || it?.id || i} src={src} alt={name} width="54" height="36" loading="lazy" decoding="async" />
            : null;
        })}
      </span>
      <b>{n} {label}</b>
      {atFull && <span className="cmp-tray-note" role="status">Four is the most you can compare</span>}
      <button className="cmp-tray-open" onClick={onCompare} type="button">
        <ArrowLeftRight /> Compare
      </button>
      <button className="cmp-tray-clear" onClick={onClear} type="button" aria-label="Clear comparison">
        <X />
      </button>
    </div>,
    document.body
  );
}

/**
 * The side-by-side modal. `rows` is `[[label, item => value]]`; a lane owns its
 * own rows (a car has mileage and steering, a machine has hours and
 * attachments) while the frame, the head, Remove and the CTA stay identical.
 */
export function CompareModal({
  items = [], rows = [], kicker = 'COMPARE', title,
  nameOf = defaultName, imageOf = defaultImage,
  onRemove, onClose, onQuote, quoteLabel = 'Request quote for best match'
}) {
  const backdrop = useRef(null);
  // Escape closes it, and the page behind must not scroll while it is open —
  // the modal is the top of the stack, so the scroll lock belongs to it.
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  if (!items.length) return null;
  const n = items.length;
  return createPortal(
    <div className="cmp-backdrop" ref={backdrop} onClick={() => onClose?.()}>
      <div className="cmp-modal" role="dialog" aria-modal="true" aria-label={`${n} compared side by side`}
        onClick={e => e.stopPropagation()}>
        <div className="cmp-head">
          <div>
            <div className="kicker">{kicker}</div>
            <h2>{title || `${n} ${n === 1 ? 'Item' : 'items'} side by side`}</h2>
          </div>
          <button onClick={() => onClose?.()} type="button" aria-label="Close comparison"><X /></button>
        </div>
        <table>
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Specification</span></th>
              {items.map((it, i) => {
                const src = imageOf(it);
                return (
                  <th key={it?.ref || it?.id || i} scope="col">
                    {src ? <img loading="lazy" decoding="async" width="96" height="62" src={src} alt={nameOf(it)} /> : null}
                    <b>{nameOf(it)}</b>
                    <button onClick={() => onRemove?.(it)} type="button">Remove</button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, get]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {items.map((it, i) => (
                  <td key={(it?.ref || it?.id || i) + label}>{safe(get, it)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {onQuote && (
          <div className="cmp-cta">
            <button className="primary" onClick={onQuote} type="button">{quoteLabel} <ArrowLeftRight size={14} /></button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

function safe(get, item) {
  try {
    const v = get ? get(item) : '';
    return v === 0 ? 0 : (v || '—');
  } catch { return '—'; }
}

export default { COMPARE_MAX, toggleCompare, CompareTray, CompareModal };
