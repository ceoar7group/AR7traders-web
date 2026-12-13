// The inventory pager, shared.
//
// 2026-12-12 (owner: "the pages once there are many cars so also the option of
// number of cars per page" — about China cars): the all-inventory page had
// pagination and a per-page chooser; the China cars page printed every car it
// had in one grid and would have grown without bound. Rather than a second
// pager that drifts, the one from inner-page.jsx moved here and both lanes
// import it. The markup and class names are unchanged (`.inv-pager`), so the
// existing stylesheet styles both.
import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export const PER_PAGE_CHOICES = [25, 50, 100];
export const DEFAULT_PER_PAGE = 25;

/** Read a remembered per-page choice, falling back to the default. */
export function readPerPage(key) {
  try {
    const v = Number(localStorage.getItem(key));
    return PER_PAGE_CHOICES.includes(v) ? v : DEFAULT_PER_PAGE;
  } catch {
    return DEFAULT_PER_PAGE;
  }
}

/** Remember the choice; a storage-denied browser keeps working in memory. */
export function writePerPage(key, value) {
  try { localStorage.setItem(key, String(value)); } catch { /* private mode */ }
}

/** How many pages a list needs — never zero, so the pager never claims "0 pages". */
export function pageCount(length, perPage) {
  const size = Number(perPage) > 0 ? Number(perPage) : DEFAULT_PER_PAGE;
  return Math.max(1, Math.ceil((Number(length) || 0) / size));
}

/** The slice of `list` on a 1-based page, clamped to a real page. */
export function pageSlice(list, page, perPage) {
  const items = Array.isArray(list) ? list : [];
  const total = pageCount(items.length, perPage);
  const safe = Math.min(Math.max(1, Number(page) || 1), total);
  const size = Number(perPage) > 0 ? Number(perPage) : DEFAULT_PER_PAGE;
  return { page: safe, total, items: items.slice((safe - 1) * size, safe * size) };
}

export function Pager({ page, total, onGo, label = 'Inventory pages' }) {
  if (total <= 1) return null;
  const nums = [];
  const push = v => { if (v >= 1 && v <= total && !nums.includes(v)) nums.push(v); };
  push(1); push(total);
  for (let d = -1; d <= 1; d++) push(page + d);
  nums.sort((a, b) => a - b);
  const out = [];
  nums.forEach((v, i) => { if (i && v - nums[i - 1] > 1) out.push('…'); out.push(v); });
  return (
    <nav className="inv-pager" aria-label={label}>
      <button disabled={page <= 1} onClick={() => onGo(page - 1)} type="button" aria-label="Previous page"><ChevronLeft /></button>
      {out.map((v, i) => v === '…'
        ? <span key={'e' + i} aria-hidden="true">…</span>
        : <button key={v} className={v === page ? 'active' : ''} onClick={() => onGo(v)} type="button" aria-current={v === page ? 'page' : undefined}>{v}</button>)}
      <button disabled={page >= total} onClick={() => onGo(page + 1)} type="button" aria-label="Next page"><ChevronRight /></button>
    </nav>
  );
}

export default Pager;
