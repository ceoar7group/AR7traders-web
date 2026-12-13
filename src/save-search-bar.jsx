// The "save this search as a stock alert" bar — one component, three lanes.
//
// 2025-11 it shipped inside src/inner-page.jsx, hard-wired to the car wording
// ("matching vehicles land in Japan") because the inventory was the only
// catalogue with alerts. Machinery kept its filters on screen and offered
// nothing to remember them: a buyer hunting a Komatsu PC200 that is not in the
// catalogue had to come back and re-check by hand.
//
// The lane prop changes three things only — the words, the lane marker written
// into the criteria (src/machinery-search.js) and the fallback enquiry text.
// The markup, the classes and the API call are identical, so the panel cannot
// drift between catalogues.
import React, { useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { criteriaIsEmpty, describeCriteria, defaultSearchName } from './saved-search.js';

const COPY = {
  cars: {
    kicker: 'Be first on new stock.',
    done: 'Saved — we will e-mail you the moment new matching stock lands in Japan.',
    signedIn: 'Save this search as a stock alert — we\u2019ll e-mail you the moment matching vehicles land in Japan.',
    signedOut: 'Tell us the car you\u2019re hunting — we\u2019ll alert you when matching vehicles land in Japan.',
    message: 'Please alert me when matching stock arrives in Japan.',
    checkbox: 'E-mail me when new matching stock arrives'
  },
  machinery: {
    kicker: 'Be first on new machines.',
    done: 'Saved — we will e-mail you the moment a machine matching this lands on the machinery desk.',
    signedIn: 'Save these filters as a machine alert — we\u2019ll e-mail you when a matching machine reaches the desk.',
    signedOut: 'Tell us the machine you\u2019re hunting — we\u2019ll alert you when one reaches the machinery desk.',
    message: 'Please alert me when matching machinery stock arrives on the desk.',
    checkbox: 'E-mail me when a matching machine arrives'
  },
  // 2026-12-12: China cars was the last lane without alerts. Its promise is
  // different from the Japan lane's — this stock is FOB at a Chinese port, and
  // it does not "land in Japan" — so the wording is its own.
  lhd: {
    kicker: 'Be first on new China cars.',
    done: 'Saved — we will e-mail you the moment a matching China car is listed, with its FOB price.',
    signedIn: 'Save these filters as a stock alert — we\u2019ll e-mail you when a matching China car is listed.',
    signedOut: 'Tell us the car you\u2019re hunting — we\u2019ll alert you when a matching China car is listed.',
    message: 'Please alert me when a matching left-hand-drive car is listed in China.',
    checkbox: 'E-mail me when a matching China car is listed'
  }
};

const linkTo = (path, navigate) => e => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(path);
};

export function SaveSearchBar({
  signedIn, session, criteria, matches, navigate, openAuction,
  fallbackInterest, lane = 'cars'
}) {
  const copy = COPY[lane] || COPY.cars;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');
  const [name, setName] = useState('');
  const [emailOn, setEmailOn] = useState(true);
  const empty = criteriaIsEmpty(criteria);

  async function save() {
    setBusy(true); setErr('');
    try {
      const r = await fetch('/api/my-account?searches=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ name: name.trim(), criteria, email_alerts: emailOn })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Could not save this search');
      setDone(true); setOpen(false);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }

  return <div className="stock-alert-wrap">
    <div className="stock-alert-bar" role="region" aria-label={lane === 'machinery' ? 'Machinery stock alerts' : lane === 'lhd' ? 'China car stock alerts' : 'Stock alerts'}>
      <div className="stock-alert-copy"><b>{copy.kicker}</b><span>{done
        ? copy.done
        : signedIn ? copy.signedIn : copy.signedOut}</span></div>
      {done
        ? <a className="primary" href="/account" onClick={linkTo('account', navigate)}>Manage my alerts <ArrowRight/></a>
        : signedIn
        ? <button className="primary" type="button" aria-expanded={open} onClick={() => setOpen(v => !v)}>{open ? 'Close' : 'Save this search'} <ArrowRight/></button>
        : <div className="stock-alert-cta">
            <a className="primary" href="/account" onClick={linkTo('account', navigate)}>Sign in for e-mail alerts <ArrowRight/></a>
            <button className="outline-btn" type="button" onClick={() => openAuction({ kind: lane === 'machinery' ? 'machinery' : lane === 'lhd' ? 'lhd' : 'contact', vehicle_interest: fallbackInterest, message: copy.message })}>Or message us</button>
          </div>}
    </div>
    {open && !done && <div className="save-search-panel">
      <div className="save-search-chips">{describeCriteria(criteria).map(c => <span key={c}>{c}</span>)}<em>{matches} matching now</em></div>
      {empty
        ? <p className="save-search-hint">Pick at least one filter above — a make, budget or year — so we know exactly what to watch for you.</p>
        : <>
            <div className="save-search-row">
              <label>ALERT NAME<input value={name} onChange={e => setName(e.target.value)} placeholder={defaultSearchName(criteria)} maxLength={60}/></label>
              <label className="save-search-check"><input type="checkbox" checked={emailOn} onChange={e => setEmailOn(e.target.checked)}/> {copy.checkbox}</label>
            </div>
            {err && <p className="save-search-err">{err}</p>}
            <div className="save-search-actions">
              <button className="primary" disabled={busy} onClick={save} type="button">{busy ? 'Saving…' : 'Save alert'} <Check/></button>
              <button className="outline-btn" type="button" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </>}
    </div>}
  </div>;
}

export default SaveSearchBar;
