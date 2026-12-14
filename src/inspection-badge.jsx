// "Inspection available" — on the card, where the buyer decides.
//
// AUDIT-2026-12-12-QA-GROWTH.md §4.2 item 8: the pre-purchase inspection was
// only mentioned inside the enquiry flow, which is later than the moment a
// buyer compares two cards. It is a service we already state on the car page
// ("Third-party inspection available before payment", src/lhd.jsx) and in the
// buyer guide, so putting it on the card adds no new claim — it only stops the
// claim from hiding until after the buyer has already committed attention.
//
// The words are fixed here, once, so the three catalogues cannot drift into
// three different promises, and so CLAIMS-POLICY.md has one place to audit:
// it is an *option the buyer can order*, never a claim that every unit has
// been inspected by us.
import React from 'react';
import { ShieldCheck } from 'lucide-react';

/** The visible words. Short enough for a card, exact about who pays for what. */
export const INSPECTION_LABEL = 'Inspection available';

/** What a screen reader (and the card's tooltip) hears, in full. */
export const INSPECTION_NOTE = 'Third-party inspection available before payment, on request';

/**
 * The pill. `compact` drops the second word on the narrowest cards, never the
 * meaning: the aria-label always carries the full sentence.
 */
export function InspectionBadge({ className = '', compact = false }) {
  return (
    <span
      className={'inspection-badge' + (compact ? ' compact' : '') + (className ? ' ' + className : '')}
      title={INSPECTION_NOTE}
      aria-label={INSPECTION_NOTE}
    >
      <ShieldCheck size={12} aria-hidden="true" />
      {INSPECTION_LABEL}
    </span>
  );
}

export default InspectionBadge;
