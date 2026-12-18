import React, { useEffect, useMemo, useState, useRef } from 'react';
import { supabase } from './supabase-client.js';
import {
  LayoutDashboard, Users, UserRound, CarFront, FileText, Ship, CheckSquare,
  Activity, LogOut, Search, Plus, Mail, MessageCircle, ChevronRight, ChevronLeft,
  Clock3, DollarSign, TrendingUp, BadgeCheck, X, Save, RefreshCw, Menu,
  ShieldCheck, Database, Trash2, Globe, Globe2, Newspaper, UserCog, ShieldAlert,
  Wallet, Settings, KeyRound, LogIn, ArrowLeft, Check, Ban, Send, Link2,
  Phone, Briefcase, Camera, Image, Images, Sun, Moon, Sparkles, Star,
  MoveLeft, MoveRight, Eye, LayoutGrid, List, Layers, Upload, ArrowRight,
  Maximize2, ZoomIn, ZoomOut, Copy, Play, Truck, Download, RotateCcw, ClipboardCopy, ExternalLink, Archive,
  ChevronDown, Percent, Bot, Stethoscope, Bell, CalendarClock, CornerDownLeft,
  PhoneCall, PhoneOff, PhoneForwarded, Voicemail, Radar, Headphones
} from 'lucide-react';
import { localTimeFor } from './call-time.js';
import siteSeed from './site-content.seed.json';
import { CurrencyProvider, CrmCurrencyPicker, RateManager, CurrencyAmount, readCurrencyAmount, CurrencyBadge, useCurrency } from './currency.jsx';
import { imageFallback, hasRetried } from './image-fallback.js';
import { updateSettingsCache } from './site-settings.js';
// 2026-11-07: the SEO desk and AI Growth merged into ONE sidebar tab — the
// Growth studio — because operating them as two tabs confused the owner.
// GrowthHub renders both desks unchanged behind a plain-language front door.
import GrowthHub from './growth-hub.jsx';
import { MACHINES, MACHINE_TYPES, listPriceUSD, machineYearText } from './machinery-data.js';
import { buildDiscountStockRows } from './stock-discount-catalogue.js';
import { RIGHTS } from './machinery-source.js';
// 2026-11-28: the two cards in the vehicle photo editor — photo → 3D, and which
// photographs are the cabin ("sit inside the car").
import CrmModel3D from './crm-model3d.jsx';
import CrmCabin from './crm-cabin.jsx';

/** How many candidates one scraper run may return to the desk. */
export const SCRAPER_RUN_LIMIT = 24;

/**
 * A failed run must not read like a clean one. The CRM has one notice bar, so
 * the kind is derived from the message itself: every failure path prefixes its
 * text with "⚠", and these are the legacy phrasings the older callers still
 * use. Cosmetic only — it changes the colour, never the words.
 */
export const NOTICE_IS_ERROR = text => /^(⚠|⚠)/.test(String(text || '').trim());

/** The basis filed on an imported photo when the operator picks none. */
export const DEFAULT_MACHINE_RIGHTS = 'supplier-listing';
import {priceWithOffer, formatDate, stockDiscountFor} from './offers.js';
import {
  EMPTY_STOCK_DISCOUNTS, STOCK_DISCOUNT_VERSION, STOCK_DISCOUNT_MIN_PERCENT,
  STOCK_DISCOUNT_MAX_PERCENT, validateStockDiscounts, parseStockDiscounts
} from './stock-discounts.js';
import './currency-crm.css';
import { LhdDesk } from './crm-lhd.jsx';
import './crm.css';
// 2026-11-25 dimensional pass (KPI/vehicle cards, sidebar, panel depth).
import './depth3d.css';

const DEMO = import.meta.env.VITE_CRM_DEMO === 'true';

// A clickable surface that is not a <button> still has to be operable by
// keyboard: Enter and Space do what a click does, and the element announces
// itself as a button. Used by the photo thumbs, record cards and notices.
// The offer panel formats money the same way everywhere: whole dollars, no
// currency symbol duplication, and the module's own currency formatter is not
// available inside the CRM shell (it is a staff view, priced in USD FOB).
const fmt0 = value => '$' + Number(value || 0).toLocaleString('en-US');
const machinePhoto = machine => (Array.isArray(machine?.images) && machine.images[0]) || machine?.image || null;

const KEY_ACTIVATE = (run) => (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); run(); } };

// RowActions lives in its own module (src/row-actions.jsx) so the AI Growth desk
// can reuse it without a circular import. It is imported (the CRM's own tables
// use it) and re-exported unchanged for every existing caller and the tests.
import { RowActions, placeMenu } from './row-actions.jsx';
// The WhatsApp desk drops a listing link into a reply, straight from the public
// pages' own share text — so what a customer receives matches the listing and
// WhatsApp draws the share card (api/_og-card.js) behind it.
import { matchStock, appendStockLink, stockRefOf, matchMachines, appendMachineLink, machineRefOf } from './stock-link.js';
import { machineUsdLabel } from './machinery-data.js';
export { RowActions, placeMenu };

const PHOTO_PRESETS = [
  {
    id: 'audi-r8',
    label: 'Audi R8 V10 Series (5 angles)',
    make: 'Audi',
    photos: [
      '/assets/gallery/audi-r8-v10-01.webp',
      '/assets/gallery/audi-r8-v10-02.webp',
      '/assets/gallery/audi-r8-v10-03.webp',
      '/assets/gallery/audi-r8-v10-04.webp',
      '/assets/gallery/audi-r8-v10-05.webp'
    ]
  },
  {
    id: 'lexus-lc500',
    label: 'Lexus LC 500 Series (5 angles)',
    make: 'Lexus',
    photos: [
      '/assets/gallery/lexus-lc-500-01.webp',
      '/assets/gallery/lexus-lc-500-02.webp',
      '/assets/gallery/lexus-lc-500-03.webp',
      '/assets/gallery/lexus-lc-500-04.webp',
      '/assets/gallery/lexus-lc-500-05.webp'
    ]
  },
  {
    id: 'toyota-landcruiser',
    label: 'Toyota Land Cruiser ZX Series (6 photos)',
    make: 'Toyota',
    photos: [
      '/assets/used-japanese-cars-auction-export-toyota-3.jpg',
      '/assets/japan-used-car-export-inventory-toyota-h-1.webp',
      '/assets/japan-used-car-export-inventory-toyota-h-2.webp',
      '/assets/japan-used-car-export-inventory-toyota-h-3.webp',
      '/assets/japan-used-car-export-inventory-toyota-h-4.webp',
      '/assets/japan-used-car-export-inventory-toyota-h-5.webp'
    ]
  },
  {
    id: 'honda-vezel',
    label: 'Honda Vezel Hybrid Stock (5 photos)',
    make: 'Honda',
    photos: [
      '/assets/japan-used-car-export-stock-honda-vezel--1.webp',
      '/assets/japan-used-car-export-stock-honda-vezel--2.webp',
      '/assets/japan-used-car-export-stock-honda-vezel--3.webp',
      '/assets/japan-used-car-export-stock-honda-vezel--4.webp',
      '/assets/japan-used-car-export-stock-honda-vezel--5.webp'
    ]
  },
  {
    id: 'toyota-mpv',
    label: 'Toyota Alphard / Noah MPV Stock (5 photos)',
    make: 'Toyota',
    photos: [
      '/assets/used-japanese-cars-auction-export-toyota-1.webp',
      '/assets/used-japanese-cars-auction-export-toyota-2.webp',
      '/assets/used-japanese-cars-auction-export-toyota-4.webp',
      '/assets/used-japanese-cars-auction-export-toyota-5.webp',
      '/assets/used-japanese-cars-auction-export-toyota-3.jpg'
    ]
  },
  {
    id: 'rolls-royce',
    label: 'Rolls-Royce Ghost & Cullinan (2 photos)',
    make: 'Rolls-Royce',
    photos: [
      '/assets/lux/rolls-royce-ghost.webp',
      '/assets/lux/rolls-royce-cullinan.webp'
    ]
  },
  {
    id: 'supercars-collection',
    label: 'Supercar Set (Ferrari, Lambo, Porsche, McLaren)',
    make: 'Supercars',
    photos: [
      '/assets/lux/ferrari-f8-tributo.webp',
      '/assets/lux/lamborghini-huracan.webp',
      '/assets/lux/porsche-911-turbo-s.webp',
      '/assets/lux/mclaren-720s.webp'
    ]
  },
  {
    id: 'grand-tourers',
    label: 'Luxury GTs (Bentley, AMG GT, BMW M8, Chiron)',
    make: 'Luxury',
    photos: [
      '/assets/lux/bentley-continental-gt.webp',
      '/assets/lux/mercedes-amg-gt.webp',
      '/assets/lux/bmw-m8-competition.webp',
      '/assets/lux/bugatti-chiron.webp'
    ]
  },
  {
    id: 'auction-inspection',
    label: 'Japan Yard Inspection & Port Prep (4 photos)',
    make: 'Inspection',
    photos: [
      '/assets/japanese-car-auction-inspection-shipping-1.webp',
      '/assets/japanese-car-auction-inspection-shipping-2.webp',
      '/assets/japanese-car-auction-inspection-shipping-3.webp',
      '/assets/japanese-car-auction-inspection-shipping-5.webp'
    ]
  }
];

// One car, one count. Since imported cars are promoted to BOTH the CRM
// inventory and the website, summing the two tables counted every promoted car
// twice (141 + 167 = 308 for ~170 real cars). Cars on both surfaces share a
// stock_no, so the real total is every CRM vehicle plus only the website
// listings whose stock number the inventory does not already hold. Listings
// without a stock number cannot be matched and count as their own car.
export function uniqueCarCount(vehicles, listings) {
  const held = new Set();
  for (const v of (vehicles || [])) {
    const ref = String(v?.stock_no || '').trim().toLowerCase();
    if (ref) held.add(ref);
  }
  let webOnly = 0;
  for (const l of (listings || [])) {
    const ref = String(l?.stock_no || '').trim().toLowerCase();
    if (!ref || !held.has(ref)) webOnly++;
  }
  return (vehicles || []).length + webOnly;
}

export function extractPhotos(item) {
  if (!item) return [];
  if (Array.isArray(item.images) && item.images.length) return item.images.filter(Boolean);
  if (typeof item.images === 'string' && item.images.trim()) {
    try {
      const parsed = JSON.parse(item.images);
      if (Array.isArray(parsed) && parsed.length) return parsed.filter(Boolean);
    } catch {
      const parts = item.images.split(',').map(s => s.trim()).filter(Boolean);
      if (parts.length) return parts;
    }
  }
  if (item.image) return [item.image];
  return [];
}

/**
 * The URL of one photo, whatever shape the record stores it in.
 *
 * 2026-12-12 (owner: "i cant see the pics or previews of the listed machines
 * properly"). Cars keep a plain list of URLs; machinery keeps `{src, rights}`
 * entries, because a machine's photograph carries the rights basis it was
 * published under. extractPhotos() returns those entries unchanged, so every
 * thumbnail, count and gallery was handed an OBJECT: the count read "Photos
 * (0)" and the tiles rendered a broken image. One normaliser, used by every
 * CRM surface that draws a photo, is the fix.
 */
export const photoSrc = photo => {
  if (!photo) return '';
  if (typeof photo === 'string') return photo.trim();
  return String(photo.src || photo.url || photo.image || '').trim();
};

/** Every photo URL of a row, main shot first, whatever entity it belongs to. */
export function galleryPhotos(row) {
  return extractPhotos(row).map(photoSrc).filter(Boolean);
}

const seed = {
  // Demo prospects so the radar explains itself before the first scan runs.
  prospects: [
    { id: 'p1', company: 'Mombasa Auto Imports', website: 'https://example-dealer.co.ke', country: 'Kenya', emails: ['sales@example-dealer.co.ke'], phones: ['+254700112233'], source_url: 'https://example-directory.com/kenya-importers', status: 'new', note: '', created_at: '2026-10-28T09:00:00Z' },
    { id: 'p2', company: 'Karachi Motors Trading', website: 'https://example-motors.pk', country: 'Pakistan', emails: ['info@example-motors.pk'], phones: ['+923001234567'], source_url: 'https://example-directory.com/pk-importers', status: 'contacted', note: 'Asked for Probox and Vitz pricing', created_at: '2026-10-25T13:00:00Z' }
  ],
  leads: [
    { id: 'l1', name: 'Ahmed Khan', email: 'ahmed@example.com', phone: '+92 300 1234567', country: 'Pakistan', vehicle_interest: 'Toyota Land Cruiser 2022+', source: 'Website', status: 'qualified', budget: 65000, assigned_to: 'Sara Malik', next_follow_up: '2026-08-25', created_at: '2026-08-23T08:30:00Z' },
    { id: 'l2', name: 'Daniel Mwangi', email: 'daniel@example.com', phone: '+254 711 223344', country: 'Kenya', vehicle_interest: 'Lexus RX 450h', source: 'WhatsApp', status: 'new', budget: 42000, assigned_to: 'Omar Ali', next_follow_up: '2026-08-24', created_at: '2026-08-23T11:10:00Z' },
    { id: 'l3', name: 'James Wilson', email: 'james@example.com', phone: '+44 7700 900123', country: 'United Kingdom', vehicle_interest: 'Audi R8 V10', source: 'Referral', status: 'proposal', budget: 165000, assigned_to: 'Sara Malik', next_follow_up: '2026-08-26', created_at: '2026-08-22T15:40:00Z' },
    { id: 'l4', name: 'Fatima Noor', email: 'fatima@example.com', phone: '+971 50 1234567', country: 'UAE', vehicle_interest: 'Rolls-Royce Cullinan', source: 'Website', status: 'negotiation', budget: 220000, assigned_to: 'Omar Ali', next_follow_up: '2026-08-24', created_at: '2026-08-21T09:20:00Z' }
  ],
  customers: [
    { id: 'c1', name: 'Imran Khan', email: 'imran@example.com', phone: '+92 333 7654321', country: 'Pakistan', total_spend: 128500, vehicles_bought: 2, status: 'active', created_at: '2026-05-10T09:00:00Z' },
    { id: 'c2', name: 'Mary Wanjiku', email: 'mary@example.com', phone: '+254 722 445566', country: 'Kenya', total_spend: 43800, vehicles_bought: 1, status: 'active', created_at: '2026-06-18T09:00:00Z' },
    { id: 'c3', name: 'Oliver Brown', email: 'oliver@example.com', phone: '+44 7911 123456', country: 'United Kingdom', total_spend: 189000, vehicles_bought: 1, status: 'vip', created_at: '2026-04-02T09:00:00Z' }
  ],
  vehicles: [
    { id: 'v1', stock_no: 'AR7-260184', make: 'Audi', model: 'R8 V10', year: 2021, price: 155000, vendor: 'USS Auction', cost_price: 128000, freight_cost: 3200, duty_cost: 0, other_cost: 1800, status: 'available', location: 'Tokyo', steering: 'RHD', image: '/assets/gallery/audi-r8-v10-01.webp', images: ['/assets/gallery/audi-r8-v10-01.webp', '/assets/gallery/audi-r8-v10-02.webp', '/assets/gallery/audi-r8-v10-03.webp', '/assets/gallery/audi-r8-v10-04.webp', '/assets/gallery/audi-r8-v10-05.webp'] },
    { id: 'v2', stock_no: 'AR7-260185', make: 'Lexus', model: 'LC 500', year: 2021, price: 95000, vendor: 'TAA Auction', cost_price: 74200, freight_cost: 2800, duty_cost: 0, other_cost: 1400, status: 'reserved', location: 'Yokohama', steering: 'LHD', image: '/assets/gallery/lexus-lc-500-01.webp', images: ['/assets/gallery/lexus-lc-500-01.webp', '/assets/gallery/lexus-lc-500-02.webp', '/assets/gallery/lexus-lc-500-03.webp', '/assets/gallery/lexus-lc-500-04.webp', '/assets/gallery/lexus-lc-500-05.webp'] },
    { id: 'v3', stock_no: 'AR7-260186', make: 'Rolls-Royce', model: 'Ghost', year: 2023, price: 189000, vendor: 'Dealer network', cost_price: 162000, freight_cost: 4100, duty_cost: 0, other_cost: 2200, status: 'available', location: 'Yokohama', steering: 'RHD', image: '/assets/lux/rolls-royce-ghost.webp', images: ['/assets/lux/rolls-royce-ghost.webp', '/assets/lux/rolls-royce-cullinan.webp'] },
    { id: 'v4', stock_no: 'AR7-260187', make: 'Toyota', model: 'Land Cruiser ZX', year: 2022, price: 58900, vendor: 'Goo-net', cost_price: 46800, freight_cost: 2100, duty_cost: 0, other_cost: 900, status: 'in_transit', location: 'Yokohama', steering: 'RHD', image: '/assets/used-japanese-cars-auction-export-toyota-3.jpg', images: ['/assets/used-japanese-cars-auction-export-toyota-3.jpg', '/assets/japan-used-car-export-inventory-toyota-h-1.webp', '/assets/japan-used-car-export-inventory-toyota-h-2.webp', '/assets/japan-used-car-export-inventory-toyota-h-3.webp', '/assets/japan-used-car-export-inventory-toyota-h-4.webp', '/assets/japan-used-car-export-inventory-toyota-h-5.webp'] }
  ],
  goonet: [
    { id: 'g1', goonet_id: '0710232A30260801W001', stock_no: '0710232A30260801W001', make: 'Toyota', model: 'Harrier S', year: 2023, km: '24,204', fuel: 'Petrol', body: 'SUV', price: '$21,000', price_jpy: 3090000, price_usd: 21000, grade: '4.5', status: 'New Arrival', location: 'Hyogo', tr: 'AT', drv: '2WD', eng: '2,000cc', seats: 5, col: 'Black', st: 'RHD', photo_count: 24, quality_score: 82, available: true, promoted: 'none', vendor: 'Goo-net', imported_at: '2026-08-26T09:00:00Z', image: 'https://picture1.goo-net.com/7000710232/30260801/J/70007102323026080100100.jpg', images: ['https://picture1.goo-net.com/7000710232/30260801/J/70007102323026080100100.jpg','https://picture1.goo-net.com/071/0710232/J/0710232A30260801W00101.jpg','https://picture1.goo-net.com/071/0710232/J/0710232A30260801W00102.jpg','https://picture1.goo-net.com/071/0710232/J/0710232A30260801W00103.jpg','https://picture1.goo-net.com/071/0710232/J/0710232A30260801W00104.jpg'] },
    { id: 'g2', goonet_id: '0208264A20260802D002', stock_no: '0208264A20260802D002', make: 'Toyota', model: 'Harrier Z Leather Package', year: 2023, km: '14,000', fuel: 'Petrol', body: 'SUV', price: '$28,100', price_jpy: 4130000, price_usd: 28100, grade: '4.5', status: 'New Arrival', location: 'Gifu', tr: 'AT', drv: '2WD', eng: '2,000cc', seats: 5, col: 'Silver Metallic', st: 'RHD', photo_count: 24, quality_score: 85, available: true, promoted: 'listings', vendor: 'Goo-net', imported_at: '2026-08-24T09:00:00Z', image: '/assets/inventory/988026080300208264002.webp', images: ['/assets/inventory/988026080300208264002.webp','https://picture1.goo-net.com/020/0208264/J/0208264A20260802D00201.webp','https://picture1.goo-net.com/020/0208264/J/0208264A20260802D00202.jpg'] },
    { id: 'g3', goonet_id: '1001974A30260726W001', stock_no: '1001974A30260726W001', make: 'Mazda', model: 'CX-30 20S L Package', year: 2021, km: '41,000', fuel: 'Petrol', body: 'SUV', price: '$14,100', price_jpy: 2070000, price_usd: 14100, grade: '4.0', status: 'New Arrival', location: 'Hiroshima', tr: 'AT', drv: '2WD', eng: '2,000cc', seats: 5, col: 'Gray Metallic', st: 'RHD', photo_count: 24, quality_score: 74, available: true, promoted: 'none', vendor: 'Goo-net', imported_at: '2026-08-20T09:00:00Z', image: '/assets/inventory/700100197430260726001.webp', images: ['/assets/inventory/700100197430260726001.webp','https://picture1.goo-net.com/100/1001974/J/1001974A30260726W00101.webp'] },
    { id: 'g4', goonet_id: '0561037A30260717W002', stock_no: '0561037A30260717W002', make: 'Honda', model: 'Vezel Hybrid Z Honda Sensing', year: 2016, km: '46,353', fuel: 'Hybrid', body: 'SUV', price: '$21,100', price_jpy: 3100000, price_usd: 21100, grade: '4.5', status: 'New Arrival', location: 'Chiba', tr: 'AT', drv: '2WD', eng: '1,500cc', seats: 5, col: 'Pearl White', st: 'RHD', photo_count: 24, quality_score: 78, available: true, promoted: 'vehicles', vendor: 'Goo-net', imported_at: '2026-08-18T09:00:00Z', image: '/assets/inventory/700056103730260717002.webp', images: ['/assets/inventory/700056103730260717002.webp','https://picture1.goo-net.com/056/0561037/J/0561037A30260717W00201.webp'] }
  ],
  quotes: [
    { id: 'q1', quote_no: 'Q-2026-1042', customer_name: 'Ahmed Khan', vehicle: 'Toyota Land Cruiser ZX', amount: 62750, status: 'sent', valid_until: '2026-08-30', created_at: '2026-08-23T10:00:00Z' },
    { id: 'q2', quote_no: 'Q-2026-1041', customer_name: 'James Wilson', vehicle: 'Audi R8 V10', amount: 161800, status: 'accepted', valid_until: '2026-08-28', created_at: '2026-08-22T10:00:00Z' },
    { id: 'q3', quote_no: 'Q-2026-1039', customer_name: 'Fatima Noor', vehicle: 'Rolls-Royce Cullinan', amount: 214500, status: 'draft', valid_until: '2026-09-01', created_at: '2026-08-21T10:00:00Z' }
  ],
  shipments: [
    { id: 's1', tracking_no: 'AR7-260184', customer_name: 'Imran Khan', vehicle: 'Toyota Land Cruiser ZX', origin: 'Yokohama', destination: 'Karachi', vessel: 'AR7 Valiant', status: 'at_sea', eta: '2026-09-08', progress: 68 },
    { id: 's2', tracking_no: 'AR7-260191', customer_name: 'Mary Wanjiku', vehicle: 'Lexus RX 450h', origin: 'Kobe', destination: 'Mombasa', vessel: 'Pacific Trader', status: 'loaded', eta: '2026-09-16', progress: 42 },
    { id: 's3', tracking_no: 'AR7-260198', customer_name: 'Oliver Brown', vehicle: 'Rolls-Royce Ghost', origin: 'Tokyo', destination: 'Southampton', vessel: 'Ever Glory', status: 'booking', eta: '2026-10-02', progress: 18 }
  ],
  tasks: [
    { id: 't1', title: 'Follow up with Ahmed on Land Cruiser quote', owner: 'Sara Malik', priority: 'high', status: 'open', due_date: '2026-08-24' },
    { id: 't2', title: 'Upload translated auction sheet for Lot 38214', owner: 'Omar Ali', priority: 'medium', status: 'in_progress', due_date: '2026-08-24' },
    { id: 't3', title: 'Confirm Karachi vessel booking', owner: 'Sara Malik', priority: 'high', status: 'open', due_date: '2026-08-25' },
    { id: 't4', title: 'Send arrival documents to UK customer', owner: 'Omar Ali', priority: 'low', status: 'done', due_date: '2026-08-23' }
  ],
  activities: [
    { id: 'a1', action: 'Quote Q-2026-1042 sent to Ahmed Khan', actor: 'Sara Malik', entity_type: 'quote', created_at: '2026-08-23T12:42:00Z' },
    { id: 'a2', action: 'New website lead received from Kenya', actor: 'System', entity_type: 'lead', created_at: '2026-08-23T11:10:00Z' },
    { id: 'a3', action: 'Shipment AR7-260184 milestone updated to At Sea', actor: 'Omar Ali', entity_type: 'shipment', created_at: '2026-08-23T09:18:00Z' },
    { id: 'a4', action: 'Audi R8 inventory record updated with new photo gallery', actor: 'Sara Malik', entity_type: 'vehicle', created_at: '2026-08-23T08:33:00Z' },
    // Call-desk entries use live timestamps so the demo dashboards show the
    // per-agent calling stats the way a working day actually looks.
    { id: 'a5', action: 'Call logged — Interested', actor: 'Sara Malik', entity_type: 'lead', entity_id: 'l1', created_at: new Date(Date.now() - 2 * 36e5).toISOString() },
    { id: 'a6', action: 'Call logged — No answer', actor: 'Omar Ali', entity_type: 'lead', entity_id: 'l2', created_at: new Date(Date.now() - 1 * 36e5).toISOString() },
    { id: 'a7', action: 'Call logged — Callback booked', actor: 'Omar Ali', entity_type: 'lead', entity_id: 'l4', created_at: new Date(Date.now() - 50 * 36e5).toISOString() }
  ]
};

const tabs = [
  ['dashboard', 'Overview', LayoutDashboard],
  ['leads', 'Leads', Users],
  // Free cold-calling desk (2026-11-11 owner request): the queue, the script,
  // the dial/WhatsApp/SMS links and the outcome log in one screen. Calls go
  // through the agent's own phone or WhatsApp — zero per-call cost.
  ['calls', 'Call desk', PhoneCall],
  // WhatsApp desk (2026-11-03 owner request): the business WhatsApp inbox
  // inside the CRM — staff and the AI agent answer customers here once the
  // (free) Meta Cloud API number is connected. See WHATSAPP-DESK.md.
  ['wa', 'WhatsApp', MessageCircle],
  // Prospect radar: public business contacts of used-car importers collected
  // by the weekly scanner, reviewed by a human, converted into leads.
  ['prospects', 'Prospects', Radar],
  ['customers', 'Customers', UserRound],
  ['accounts', 'Customer accounts', Wallet],
  // Inventory and the website showroom are ONE tab: the same cars, two faces.
  // A sub-tab toggle inside the panel (see carSub) switches between the CRM
  // inventory records and the cars published on the website.
  ['vehicles', 'Cars', CarFront],
  ['sourcing', 'Profit & sourcing', DollarSign],
  ['goonet', 'Japan car desk', Globe2],
  ['quotes', 'Quotes', FileText],
  ['shipments', 'Shipments', Ship],
  ['tasks', 'Tasks', CheckSquare],
  ['routes', 'Shipping routes', Ship],
  ['articles', 'News & guides', Newspaper],
  ['machinery', 'Machinery desk', Truck],
  ['lhd', 'Chinese cars desk', CarFront],
  ['approvals', 'Approvals', ShieldAlert],
  ['team', 'Team & permissions', UserCog],
  ['people', 'People & payroll', Briefcase],
  ['settings', 'Website settings', Settings],
  ['offers', 'Price offers', Percent],
  // ONE growth tab (2026-11-07): the SEO desk and the AI Growth agents are
  // two views of the same job — be found, convert, repeat — so they live in
  // one "Growth studio" with a Start-here view for non-technical operators.
  // The old tab ids 'seo' and 'agents' still navigate here (deep links from
  // the Offers view, Guardian and the Upgrade Advisor keep working).
  ['seo', 'Growth studio', Search],
  ['guardian', 'Site guardian', ShieldCheck],
  ['activities', 'Activity log', Activity]
];

// Refresh-safe desks (2026-11-11 owner report: "on refresh it does not remain
// on the same page"). The active desk lives in the URL hash — /crm#leads,
// /crm#vehicles/listings — so a reload, a bookmark or a shared link all land
// on the same desk instead of bouncing back to the overview.
const TAB_IDS = new Set(tabs.map(([id]) => id));
function deskFromHash() {
  try {
    const [t, sub] = String(window.location.hash || '').replace(/^#/, '').split('/');
    if (t === 'listings') return { tab: 'vehicles', carSub: 'listings' }; // legacy id
    if (TAB_IDS.has(t)) return { tab: t, carSub: t === 'vehicles' && sub === 'listings' ? 'listings' : 'vehicles' };
    // No (valid) hash — e.g. a plain /crm bookmark, a link from the website
    // header, or anything that stripped the fragment. Reopen the desk this
    // device used last (2026-11-13 owner report: a refresh still landed on
    // the overview). The overview stays the first-ever-visit default.
    const last = String(lsGet('ar7-crm-desk') || '');
    const [lt, lsub] = last.split('/');
    if (TAB_IDS.has(lt)) return { tab: lt, carSub: lt === 'vehicles' && lsub === 'listings' ? 'listings' : 'vehicles' };
  } catch { /* no window (tests/SSR): fall through */ }
  return { tab: 'dashboard', carSub: 'vehicles' };
}

const PERM_LABELS = {
  'leads.write': 'Add / edit leads',
  'customers.write': 'Add / edit customers',
  'vehicles.write': 'Add / edit inventory',
  'orders.write': 'Add / edit orders',
  'payments.write': 'Record & apply payments',
  'quotes.write': 'Add / edit quotes',
  'shipments.write': 'Add / edit shipments',
  'tasks.write': 'Add / edit tasks',
  'site.write': 'Edit the public website',
  'team.manage': 'Manage team members',
  'approvals.decide': 'Approve or reject requests',
  'delete.direct': 'Delete without approval',
  'customer.login_as': 'Open a customer account',
  'settings.write': 'Change website settings',
  'hr.view': 'View staff & performance',
  'hr.manage': 'Add / edit staff records',
  'payroll.view': 'View salaries & payslips',
  'payroll.manage': 'Run payroll & mark paid'
};

const ROLE_LIST = ['admin', 'manager', 'sales', 'accounts', 'viewer'];

// Which permission gates writes to each tab. Mirrors WRITE_PERM in
// api/crm.js (and the site.write gate in api/site-content.js) so the buttons
// the CRM shows match what the API will actually accept.
const ENTITY_WRITE_PERM = {
  leads: 'leads.write', customers: 'customers.write', vehicles: 'vehicles.write',
  quotes: 'quotes.write', shipments: 'shipments.write', tasks: 'tasks.write',
  listings: 'site.write', routes: 'site.write', articles: 'site.write', goonet: 'site.write',
  machinery: 'site.write',
  // Outreach surfaces ride the leads permission — same people, same job.
  wa: 'leads.write', prospects: 'leads.write'
};
const SITE_ENTITIES = ['listings', 'routes', 'articles'];

// ---------------------------------------------------------------------------
//  Field option sets — dropdowns replace free text so records stay clean,
//  filterable and consistent across the team.
// ---------------------------------------------------------------------------
const OPT = {
  countries: ['Pakistan', 'UAE', 'Kenya', 'Tanzania', 'United Kingdom', 'New Zealand', 'Australia', 'USA', 'South Africa', 'Ghana', 'Nigeria', 'Egypt', 'Jordan', 'Qatar', 'Saudi Arabia', 'Bangladesh', 'Sri Lanka', 'Japan', 'Other'],
  leadStatus: ['new', 'qualified', 'proposal', 'negotiation', 'won', 'lost'],
  leadSource: ['Website', 'Website contact', 'Website signup', 'Auction access', 'Vehicle enquiry', 'Machinery enquiry', 'WhatsApp', 'Referral', 'Instagram', 'Facebook', 'YouTube', 'Walk-in', 'Other'],
  customerStatus: ['active', 'vip', 'dormant', 'blocked'],
  vehicleStatus: ['available', 'reserved', 'sold', 'in_preparation', 'in_transit', 'auction_watch'],
  listingStatus: ['In Stock', 'New Arrival', 'Auction', 'Reserved', 'Sold'],
  quoteStatus: ['draft', 'sent', 'accepted', 'declined', 'expired'],
  shipmentStatus: ['booking', 'documents', 'loaded', 'at_sea', 'customs', 'delivered'],
  taskStatus: ['open', 'in_progress', 'done'],
  taskPriority: ['low', 'medium', 'high', 'urgent'],
  steering: ['RHD', 'LHD'],
  fuel: ['Petrol', 'Hybrid', 'Plug-in Hybrid', 'Diesel', 'Electric'],
  body: ['Sedan', 'SUV', 'MPV', 'Hatchback', 'Luxury', 'Supercar', 'Hypercar', 'Van', 'Kei', 'Truck'],
  transmission: ['AT', 'CVT', 'DCT', 'MT'],
  drivetrain: ['2WD', '4WD', 'AWD', 'RWD'],
  currencies: ['USD', 'JPY', 'EUR', 'GBP', 'AUD', 'NZD', 'CAD', 'AED', 'SAR', 'PKR', 'KES'],
  grade: ['S', '5.0', '4.5', '4.0', '3.5', '3.0', '2.5', 'R', 'RA'],
  articleCategory: ['MARKET WATCH', 'BUYING GUIDE', 'LOGISTICS', 'AUCTION', 'COMPANY'],
  vendors: ['Goo-net', 'USS Auction', 'TAA Auction', 'JU Auction', 'CAA Auction', 'Other Auction', 'Dealer network', 'Private sale', 'Trade-in', 'Other']
};
const YEAR_THIS = new Date().getFullYear();
const YEARS = Array.from({ length: YEAR_THIS - 1994 }, (_, i) => YEAR_THIS + 1 - i);

// Field tuple: [key, label, type, opts] — type: text|number|date|select|textarea|check|year
const configs = {
  leads: {
    title: 'Sales leads', subtitle: 'Capture, qualify and convert enquiries into sales.',
    statusOptions: OPT.leadStatus,
    fields: [
      ['name', 'Full name', 'text', { required: true, placeholder: 'e.g. Ahmed Khan', section: 'Contact' }],
      ['email', 'Email', 'text', { placeholder: 'name@email.com', section: 'Contact' }],
      ['phone', 'Phone / WhatsApp', 'text', { placeholder: '+92 300 1234567', section: 'Contact' }],
      ['country', 'Country', 'select', { options: OPT.countries, section: 'Contact' }],
      ['vehicle_interest', 'Vehicle interest', 'text', { placeholder: 'e.g. Toyota Land Cruiser 2022+', section: 'Interest' }],
      ['budget', 'Budget (USD)', 'number', { min: 0, step: 100, placeholder: '65000', section: 'Interest' }],
      ['source', 'Lead source', 'select', { options: OPT.leadSource, section: 'Interest' }],
      ['referral_code', 'Referral code', 'text', { placeholder: 'AR7-7KQ2M', section: 'Interest', hint: 'The customer whose share code this enquiry quoted — find them under Customers' }],
      ['status', 'Pipeline stage', 'select', { options: OPT.leadStatus, section: 'Pipeline' }],
      ['assigned_to', 'Assigned agent', 'text', { placeholder: 'Who owns this lead?', section: 'Pipeline' }],
      ['next_follow_up', 'Next follow-up', 'date', { section: 'Pipeline' }],
      ['notes', 'Notes', 'textarea', { placeholder: 'Requirements, auction sheet questions, agreed terms…', section: 'Pipeline' }]
    ]
  },
  customers: {
    title: 'Customers', subtitle: 'Buyer profiles, order history and customer lifetime value.',
    statusOptions: OPT.customerStatus,
    fields: [
      ['name', 'Full name', 'text', { required: true, section: 'Contact' }],
      ['email', 'Email', 'text', { section: 'Contact' }],
      ['phone', 'Phone / WhatsApp', 'text', { section: 'Contact' }],
      ['country', 'Country', 'select', { options: OPT.countries, section: 'Contact' }],
      ['status', 'Status', 'select', { options: OPT.customerStatus, section: 'Account' }],
      ['total_spend', 'Total spend (USD)', 'number', { min: 0, section: 'Account' }],
      ['vehicles_bought', 'Vehicles bought', 'number', { min: 0, section: 'Account' }],
      ['notes', 'Notes', 'textarea', { placeholder: 'Preferences, payment terms, port of choice…', section: 'Account' }]
    ]
  },
  vehicles: {
    title: 'Vehicle inventory', subtitle: 'Showroom stock, Japan auction purchases and vehicles in preparation.',
    statusOptions: OPT.vehicleStatus,
    fields: [
      ['stock_no', 'Stock no.', 'text', { required: true, placeholder: 'AR7-260184', section: 'Identity' }],
      ['make', 'Make', 'text', { required: true, placeholder: 'Toyota', section: 'Identity' }],
      ['model', 'Model', 'text', { required: true, placeholder: 'Land Cruiser ZX', section: 'Identity' }],
      ['year', 'Year', 'year', { section: 'Identity' }],
      ['price', 'Selling price (USD)', 'number', { min: 0, step: 100, placeholder: '58900', section: 'Pricing & status' }],
      ['vendor', 'Sourcing vendor', 'select', { options: OPT.vendors, section: 'Pricing & status', hint: 'Where this vehicle was sourced — used for profit reporting' }],
      ['cost_price', 'Purchase cost (USD)', 'number', { min: 0, step: 100, placeholder: '52000', section: 'Pricing & status', hint: 'What you paid the vendor' }],
      ['freight_cost', 'Freight cost (USD)', 'number', { min: 0, step: 50, placeholder: '1800', section: 'Pricing & status' }],
      ['duty_cost', 'Duty / tax (USD)', 'number', { min: 0, step: 50, placeholder: '2400', section: 'Pricing & status' }],
      ['other_cost', 'Other costs (USD)', 'number', { min: 0, step: 50, placeholder: '600', section: 'Pricing & status', hint: 'Inspection, prep, docs, insurance…' }],
      ['sourcing_currency', 'Sourcing currency', 'select', { options: OPT.currencies, section: 'Pricing & status', hint: 'Currency the vehicle was purchased in (JPY for auctions, USD default)' }],
      ['status', 'Status', 'select', { options: OPT.vehicleStatus, section: 'Pricing & status' }],
      ['location', 'Location', 'text', { placeholder: 'Yokohama yard / USS Tokyo', section: 'Pricing & status' }],
      ['steering', 'Steering', 'select', { options: OPT.steering, section: 'Specs' }],
      ['colour', 'Colour', 'text', { section: 'Specs' }],
      ['interior', 'Interior', 'text', { section: 'Specs' }],
      ['image', 'Cover photo path', 'text', { placeholder: '/assets/… or https://…', section: 'Media & notes' }],
      ['notes', 'Notes', 'textarea', { placeholder: 'Auction grade, inspection remarks, preparation to-do…', section: 'Media & notes' }]
    ]
  },
  quotes: {
    title: 'Quotes', subtitle: 'FOB, CIF and landed-cost export proposals.',
    statusOptions: OPT.quoteStatus,
    fields: [
      ['quote_no', 'Quote no.', 'text', { required: true, placeholder: 'Q-2026-1042' }],
      ['customer_name', 'Customer', 'text', { required: true }],
      ['vehicle', 'Vehicle', 'text', { placeholder: '2022 Toyota Land Cruiser ZX' }],
      ['amount', 'Amount (USD)', 'number', { min: 0, step: 50 }],
      ['status', 'Status', 'select', { options: OPT.quoteStatus }],
      ['valid_until', 'Valid until', 'date'],
      ['notes', 'Notes', 'textarea', { placeholder: 'CIF breakdown, inclusions, conditions…' }]
    ]
  },
  shipments: {
    title: 'Shipments', subtitle: 'Port-to-port tracking, vessel bookings and milestone updates.',
    statusOptions: OPT.shipmentStatus,
    fields: [
      ['tracking_no', 'Tracking no.', 'text', { required: true, placeholder: 'AR7-260184' }],
      ['customer_name', 'Customer', 'text'],
      ['vehicle', 'Vehicle', 'text', { required: true }],
      ['origin', 'Origin port', 'text', { placeholder: 'Yokohama' }],
      ['destination', 'Destination port', 'text', { placeholder: 'Karachi' }],
      ['vessel', 'Vessel', 'text'],
      ['status', 'Status', 'select', { options: OPT.shipmentStatus }],
      ['eta', 'ETA', 'date'],
      ['progress', 'Progress %', 'number', { min: 0, max: 100, hint: '0–100' }],
      ['notes', 'Notes', 'textarea', { placeholder: 'Documents handed over, customs agent, BL number…' }]
    ]
  },
  listings: {
    title: 'Website cars', subtitle: 'Live inventory published on the public AR7 website showroom.',
    statusOptions: OPT.listingStatus,
    fields: [
      ['stock_no', 'Stock no.', 'text', { required: true, placeholder: 'AR7-26001', section: 'Identity' }],
      ['make', 'Make', 'text', { required: true, section: 'Identity' }],
      ['model', 'Model', 'text', { required: true, section: 'Identity' }],
      ['year', 'Year', 'year', { section: 'Identity' }],
      ['price', 'Display price', 'text', { placeholder: '$58,900', section: 'Pricing & status', hint: 'Shown verbatim on the website' }],
      ['status', 'Status badge', 'select', { options: OPT.listingStatus, section: 'Pricing & status' }],
      ['location', 'Location', 'text', { section: 'Pricing & status' }],
      ['published', 'Visible on website', 'check', { section: 'Pricing & status' }],
      ['km', 'Mileage', 'text', { placeholder: '18,400', section: 'Specs' }],
      ['fuel', 'Fuel', 'select', { options: OPT.fuel, section: 'Specs' }],
      ['body', 'Body type', 'select', { options: OPT.body, section: 'Specs' }],
      ['grade', 'Auction grade', 'select', { options: OPT.grade, section: 'Specs' }],
      ['tr', 'Transmission', 'select', { options: OPT.transmission, section: 'Specs' }],
      ['drv', 'Drivetrain', 'select', { options: OPT.drivetrain, section: 'Specs' }],
      ['eng', 'Engine', 'text', { placeholder: '3,500cc', section: 'Specs' }],
      ['seats', 'Seats', 'number', { min: 1, max: 12, section: 'Specs' }],
      ['col', 'Colour', 'text', { section: 'Details' }],
      ['st', 'Steering', 'select', { options: OPT.steering, section: 'Details' }],
      ['image', 'Cover photo path', 'text', { placeholder: '/assets/… (first gallery photo is used)', section: 'Details' }],
      ['video', 'Video walkaround', 'text', { placeholder: 'https://youtu.be/…', section: 'Details', hint: 'YouTube link — the car page shows a click-to-play walkaround player' }],
      ['sort_order', 'Sort order', 'number', { min: 0, section: 'Details', hint: 'Lower numbers appear first' }]
    ]
  },
  goonet: {
    title: 'Japan car desk', subtitle: 'Cars imported from the Japanese dealer feed with quality-gated photos. Move the best ones to the website or CRM inventory.',
    statusOptions: ['New Arrival', 'In Stock', 'Reserved', 'Sold'],
    fields: [
      ['make', 'Make', 'text', { required: true, section: 'Identity' }],
      ['model', 'Model', 'text', { required: true, section: 'Identity' }],
      ['year', 'Year', 'year', { section: 'Identity' }],
      ['stock_no', 'Goo-net stock no.', 'text', { section: 'Identity' }],
      ['goonet_id', 'Goo-net car id', 'text', { section: 'Identity' }],
      ['price', 'Display price', 'text', { placeholder: '$21,000', section: 'Pricing & status' }],
      ['price_jpy', 'Asking price (JPY)', 'number', { min: 0, section: 'Pricing & status' }],
      ['price_usd', 'Est. price (USD)', 'number', { min: 0, section: 'Pricing & status' }],
      ['status', 'Status', 'select', { options: ['New Arrival', 'In Stock', 'Reserved', 'Sold'], section: 'Pricing & status' }],
      ['available', 'Visible on website', 'check', { section: 'Pricing & status', hint: 'Untick to delist from the Japan cars page and all inventory' }],
      ['km', 'Mileage', 'text', { placeholder: '24,000', section: 'Specs' }],
      ['fuel', 'Fuel', 'select', { options: OPT.fuel, section: 'Specs' }],
      ['body', 'Body type', 'select', { options: OPT.body, section: 'Specs' }],
      ['grade', 'Grade', 'select', { options: OPT.grade, section: 'Specs' }],
      ['tr', 'Transmission', 'select', { options: OPT.transmission, section: 'Specs' }],
      ['drv', 'Drivetrain', 'select', { options: OPT.drivetrain, section: 'Specs' }],
      ['eng', 'Engine', 'text', { placeholder: '2,000cc', section: 'Specs' }],
      ['seats', 'Seats', 'number', { min: 1, max: 12, section: 'Specs' }],
      ['col', 'Colour', 'text', { section: 'Details' }],
      ['st', 'Steering', 'select', { options: OPT.steering, section: 'Details' }],
      ['location', 'Location', 'text', { placeholder: 'Aichi', section: 'Details' }],
      ['photo_count', 'Photo count', 'number', { min: 0, section: 'Details' }],
      ['quality_score', 'Quality score', 'number', { min: 0, section: 'Details', hint: 'Set by the importer — higher is better' }],
      ['promoted', 'Promoted to', 'text', { section: 'Details', hint: 'none · listings · vehicles · both' }],
      ['image', 'Cover photo path', 'text', { section: 'Media & notes' }],
      ['goonet_url', 'Goo-net URL', 'text', { placeholder: 'https://www.goo-net.com/usedcar/spread/…', section: 'Media & notes' }]
    ]
  },
  routes: {
    title: 'Shipping routes', subtitle: 'Destinations and freight rates used by the shipping calculator.',
    fields: [
      ['country', 'Country', 'text', { required: true, section: 'Route' }],
      ['port', 'Port', 'text', { section: 'Route' }],
      ['transit', 'Transit time', 'text', { placeholder: '18–24 days', section: 'Route' }],
      ['popular', 'Popular models', 'text', { placeholder: 'Land Cruiser · Vezel · Mira', section: 'Route' }],
      ['freight_base', 'Base freight (USD)', 'number', { min: 0, section: 'Rates' }],
      ['duty_pct', 'Import duty %', 'number', { min: 0, max: 200, section: 'Rates' }],
      ['lon', 'Map longitude', 'number', { min: -180, max: 180, step: 0.0001, section: 'Map & visibility' }],
      ['lat', 'Map latitude', 'number', { min: -90, max: 90, step: 0.0001, section: 'Map & visibility' }],
      ['sort_order', 'Sort order', 'number', { min: 0, section: 'Map & visibility' }],
      ['published', 'Visible on website', 'check', { section: 'Map & visibility' }]
    ]
  },
  articles: {
    title: 'News & guides', subtitle: 'Market insights, export guides and company updates published on the site.',
    fields: [
      ['title', 'Headline', 'text', { required: true }],
      ['category', 'Category', 'select', { options: OPT.articleCategory }],
      ['date', 'Published date', 'text', { placeholder: 'Aug 18, 2026' }],
      ['read_min', 'Read minutes', 'number', { min: 1 }],
      ['image', 'Cover photo path', 'text', { placeholder: 'Leave blank — a unique, unused cover is assigned automatically' }],
      ['published', 'Visible on website', 'check'],
      ['sort_order', 'Sort order', 'number', { min: 0 }],
      ['excerpt', 'Excerpt', 'textarea', { rows: 2, placeholder: 'One-sentence teaser shown on cards' }],
      ['body', 'Body text', 'textarea', { rows: 8, placeholder: 'Full article. Blank line = new paragraph.' }]
    ]
  },
  machinery: {
    title: 'Machinery desk',
    subtitle: 'Excavators, loaders, trucks and cranes sourced to order from vetted Chinese suppliers. Every machine here is listed on the website — Unpublish is how you deliberately take one down.',
    statusOptions: ['Available', 'Reserved', 'Sold', 'Archived'],
    fields: [
      ['ref', 'Reference', 'text', { required: true, section: 'Machine', placeholder: 'AR7-MC-001' }],
      ['type', 'Type', 'select', { options: MACHINE_TYPES, required: true, section: 'Machine' }],
      ['brand', 'Brand', 'text', { required: true, section: 'Machine', placeholder: 'Doosan' }],
      ['model', 'Model', 'text', { required: true, section: 'Machine', placeholder: 'DX300LC-9C' }],
      ['year', 'Year', 'number', { min: 1980, max: 2100, section: 'Machine' }],
      ['hours', 'Hours', 'number', { min: 0, section: 'Machine' }],
      ['price_usd', 'Indicative FOB price (USD)', 'number', { min: 0, section: 'Pricing' }],
      ['status', 'Status', 'select', { options: ['Available', 'Reserved', 'Sold', 'Archived'], section: 'Availability' }],
      ['origin', 'Origin', 'text', { section: 'Availability', placeholder: 'China' }],
      ['location', 'Location', 'text', { section: 'Availability', placeholder: 'Hunan' }],
      ['summary', 'Summary', 'textarea', { rows: 3, section: 'Description', placeholder: 'One paragraph a buyer reads before enquiring.' }],
      ['published', 'Listed on the website', 'check', { section: 'Visibility' }],
      ['sort_order', 'Sort order', 'number', { min: 0, section: 'Visibility' }]
    ]
  },
  tasks: {
    title: 'Tasks', subtitle: 'Customer follow-ups, inspection sheets and operational workflows.',
    statusOptions: OPT.taskStatus,
    fields: [
      ['title', 'Task', 'text', { required: true, placeholder: 'Follow up with Ahmed on Land Cruiser quote' }],
      ['owner', 'Owner', 'text'],
      ['priority', 'Priority', 'select', { options: OPT.taskPriority }],
      ['status', 'Status', 'select', { options: OPT.taskStatus }],
      ['due_date', 'Due date', 'date'],
      ['notes', 'Notes', 'textarea']
    ]
  }
};

const money = n => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(Number(n) || 0);
const pretty = s => (s || '').replaceAll('_', ' ').replace(/\b\w/g, x => x.toUpperCase());
// Column headings the database name cannot express well. `created_by_name` is
// how the row is STORED; "Added by" is what the owner asked to see.
const COLUMN_LABELS = {
  price_usd: 'Price (indicative FOB)',
  created_by_name: 'Added by',
  published_by_name: 'Published by',
  photos: 'Photos',
  ref: 'Ref'
};
const columnLabel = k => COLUMN_LABELS[k] || pretty(k);
const date = s => s ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(s)) : '—';
const todayKey = () => new Date().toISOString().slice(0, 10);
const isOverdue = d => !!d && String(d).slice(0, 10) < todayKey();
const addDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
// Multi-word statuses like "In Stock" cannot be CSS classes as-is — slug them.
const statusClass = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

// Download the current view as CSV so records can move into spreadsheets,
// accounting tools or WhatsApp without copy-paste drudgery.
function exportCsv(entity, rows) {
  const cols = tableColumns(entity).length ? tableColumns(entity) : Object.keys(rows[0] || {});
  const esc = v => {
    if (v == null) return '';
    if (Array.isArray(v)) v = v.join(' | ');
    if (typeof v === 'object') v = JSON.stringify(v);
    const s = String(v);
    return /[",\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
  };
  const csv = [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `ar7-${entity}-${todayKey()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// 2026-11-08: whole-desk backup. Every table currently loaded in the CRM
// (leads, customers, vehicles, listings, quotes, shipments, …) lands in ONE
// dated JSON file, so the owner's backups cover data as well as code — the
// code side is covered by the GitHub archive download.
function exportAllJson(rows) {
  const tables = {};
  for (const [entity, list] of Object.entries(rows || {})) {
    if (Array.isArray(list) && list.length) tables[entity] = list;
  }
  const payload = { exported_at: new Date().toISOString(), source: 'AR7 CRM', tables };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 1)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `ar7-crm-backup-${todayKey()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * The machinery desk's demo data is the same twelve machines the public site
 * ships with, mapped into the CRM's shape. Demo mode therefore shows a real,
 * working desk instead of an empty table, and the columns the owner asked for
 * (added-by, published-by) have something in them from the first render.
 */
function machinerySeed() {
  const listed = MACHINES.map((m, i) => ({
    ...m,
    price_usd: m.price || m.supplierPrice || 0,
    images: (m.images || []).map(src => ({ src, rights: 'own-photo' })),
    created_by_name: 'AR7 Traders',
    published_by_name: 'AR7 Traders',
    published: true,
    sort_order: i
  }));
  // One machine that was imported from a link without a rights basis: no
  // photographs and no price. It is PUBLISHED — every machine is — but it sits
  // in the review queue, which is exactly the machine the desk has to surface
  // rather than hide among the finished ones.
  const needsAttention = {
    id: 'mch-demo-review',
    ref: 'AR7-MC-DEMO',
    type: 'Excavators',
    brand: 'Sany',
    model: 'SY215C',
    name: 'Sany SY215C',
    year: 2021,
    hours: 3100,
    price_usd: null,
    supplierPrice: null,
    summary: 'Imported from a supplier link without a rights basis, so it has no photographs yet.',
    specs: [],
    images: [],
    image: '',
    photosPending: true,
    status: 'Available',
    origin: 'China',
    location: 'Hunan',
    // Provenance: the importer published it, not a person.
    source_url: 'https://supplier.example/p/sany-sy215c',
    adapter: 'product-page',
    rights_basis: null,
    imported_at: '2026-10-01T03:40:00Z',
    source_last_seen_at: '2026-10-01T03:40:00Z',
    created_by_name: 'Importer (auto)',
    published_by: 'auto',
    published_by_name: 'Importer (auto)',
    published: true,
    sort_order: listed.length
  };
  return [...listed, needsAttention];
}

/**
 * The catalogue the PUBLIC website ships with (src/machinery-data.js). The
 * machinery page falls back to it whenever the database has nothing published,
 * so those machines are on the website while being absent from the desk — the
 * owner's "the machines already on the website should be editable here".
 *
 * They are listed in the desk flagged `_notInDesk`; one click writes the real
 * row (Add to desk / Add all), after which they are ordinary records that can
 * be edited, re-photographed, unpublished or deleted like any other machine.
 */
export function machineryWebsiteCatalogue() {
  return MACHINES.map((m, i) => ({
    ...m,
    id: null,
    price_usd: m.price || m.supplierPrice || 0,
    images: (m.images || []).map(src => ({ src, rights: 'own-photo' })),
    published: true,
    status: m.status || 'Available',
    sort_order: Number.isFinite(Number(m.sort_order)) ? Number(m.sort_order) : i,
    adapter: m.adapter || 'bundled-catalogue',
    _notInDesk: true
  }));
}

/** Desk rows + any bundled catalogue machine the desk does not hold yet. */
export function withWebsiteCatalogue(rows) {
  const held = new Set();
  for (const r of rows || []) {
    if (r?.ref) held.add(String(r.ref).trim().toUpperCase());
    if (r?.id) held.add(String(r.id));
  }
  const extra = machineryWebsiteCatalogue().filter(m => !held.has(String(m.ref).toUpperCase()) && !held.has(String(m.id)));
  return [...(rows || []), ...extra];
}

/** The row a website-catalogue entry becomes when it is added to the desk. */
export function machineryCreatePayload(row, { publish = true } = {}) {
  const out = {};
  for (const k of ['ref', 'type', 'brand', 'model', 'year', 'hours', 'price_usd', 'summary', 'specs', 'images',
    'status', 'origin', 'location', 'sort_order']) {
    if (row?.[k] !== undefined && row[k] !== null && row[k] !== '') out[k] = row[k];
  }
  out.published = publish;
  return out;
}

function baseData(entity) {
  if (entity === 'machinery') return machinerySeed();
  return SITE_ENTITIES.includes(entity) ? (siteSeed[entity] || []) : (seed[entity] || []);
}
// localStorage throws in Safari private mode and when storage is full. The CRM
// demos must still open, so every read and write goes through these two.
function lsGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function lsSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* private mode: keep going */ }
}
function demoRead(entity) {
  const stored = lsGet('ar7-crm-' + entity);
  if (!stored) return baseData(entity);
  try { return JSON.parse(stored); } catch { return baseData(entity); }
}
function demoWrite(entity, rows) {
  lsSet('ar7-crm-' + entity, JSON.stringify(rows));
}

async function api(entity, token, options = {}) {
  const { id, all, ...init } = options;
  const base = entity === 'goonet' ? '/api/goonet-stock'
    : (SITE_ENTITIES.includes(entity) ? '/api/site-content' : '/api/crm');
  // Machinery rides the SAME counted function as the other website content but
  // is dispatched on ?machinery=<action> rather than ?entity=… — see
  // api/site-content.js. It is not in SITE_ENTITIES because it needs its own
  // URL shape and its own publish/unpublish actions.
  if (entity === 'machinery') {
    const method = String(init.method || 'GET').toUpperCase();
    const action = method === 'POST' ? 'create' : method === 'PATCH' ? 'update' : method === 'DELETE' ? 'delete' : 'list';
    // The CRM always wants everything, including unpublished rows, so a
    // machine can be re-published without a database query.
    return fetch('/api/site-content?machinery=' + action
      + (id ? '&id=' + encodeURIComponent(id) : '')
      + (action === 'list' && all ? '&all=1' : ''), {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(init.headers || {}) }
    }).then(async res => {
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Request failed');
      return res.json();
    });
  }
  // `all=1` asks for the complete set instead of the public one. For dealer
  // stock it is the signed-in CRM view: delisted cars included (so Re-list is
  // reachable) and never cached, so a fresh promotion is visible at once.
  const wantsAll = SITE_ENTITIES.includes(entity) || (entity === 'goonet' && !!all);
  const url = base + '?entity=' + encodeURIComponent(entity) + (id ? '&id=' + encodeURIComponent(id) : '') + (wantsAll ? '&all=1' : '');
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(init.headers || {}) } });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Request failed');
  return res.json();
}

/** Publish, unpublish or archive one machine (POST ?machinery=<action>). */
async function machineryAction(action, id, token) {
  return call('/api/site-content?machinery=' + encodeURIComponent(action), token, {
    method: 'POST', body: JSON.stringify({ id })
  });
}

/**
 * Turn a failed entity read into the issue the desk shows.
 *
 * WHY: loadAll() used to swallow every failure into `[]`, so the machinery desk
 * rendered an empty table (or, worse, looked healthy because the built-in
 * website catalogue filled it) while production answered "Could not find the
 * table 'public.machinery' in the schema cache". The server has always sent the
 * state and the file to run; this keeps them, and separates a MISSING STORAGE
 * from an ordinary read error so the desk can say which one it is.
 *
 * Pure and exported so the shapes are unit-tested (scripts/machinery-receipt.test.jsx).
 */
export function describeLoadFailure(entity, error) {
  const body = error?.body || {};
  const storage = body.storage || null;
  const state = storage?.state || body.state || null;
  const missingTable = state === 'missing-table' || state === 'missing-tables'
    || /does not exist|schema cache|relation .* does not exist/i.test(body.details || error?.message || '');
  return {
    entity,
    error: error?.message || 'The records could not be read.',
    stage: body.stage || null,
    storage,
    state,
    missingTable,
    // No storage means no writes: the desk must not offer a button whose only
    // possible answer is another copy of this failure.
    writesBlocked: missingTable,
    title: missingTable ? 'Machinery storage does not exist yet' : 'Machinery records could not be read',
    ownerAction: body.ownerAction || storage?.ownerAction || null
  };
}

/**
 * The machinery desk's storage alert.
 *
 * WHY: the desk rendered a machine list whether or not the database could be
 * read — in demo mode, or with the bundled catalogue as a fallback — so "the
 * public.machinery table was never created" produced an EMPTY desk, not a
 * broken one, and nothing on screen asked for the migration. This is that
 * sentence, in the operator's words, with the file to run and a button that
 * asks the server for a fresh diagnosis. Presentational on purpose: the state
 * and the network call live in the tab, and the DOM is asserted by
 * scripts/machinery-receipt.test.jsx.
 */
export function MachineryStorageAlert({ issue, busy = false, onDiagnose }) {
  if (!issue) return null;
  return (
    <div className="crm-storage-alert" role="alert">
      <ShieldAlert size={16} />
      <div>
        <b>{issue.title}</b>
        <p>{issue.error}</p>
        {(issue.storage || issue.state) && (
          <p>
            State: <code>{issue.state || issue.storage?.state || 'unknown'}</code>
            {issue.storage?.table ? <> · table <code>{issue.storage.table}</code></> : null}
          </p>
        )}
        {issue.ownerAction && <p className="crm-storage-fix"><b>Fix:</b> {issue.ownerAction}</p>}
        <p>
          The machine list below is the <b>built-in website catalogue</b>, not your database records.
          Imports, price refreshes and the nightly job cannot work until this is fixed, so every
          button that reads or writes stored machines is disabled until the migration is run.
        </p>
      </div>
      <button type="button" className="crm-add" disabled={busy} onClick={onDiagnose}>
        <Stethoscope size={14} /> {busy ? 'Checking storage…' : 'Run storage diagnostic'}
      </button>
    </div>
  );
}

/**
 * The read-only answer from ?machinery=doctor: one row per check, the fix on
 * the rows that failed, and nothing that implies a change was made.
 */
export function MachineryDoctorReport({ report, onDismiss }) {
  if (!report) return null;
  return (
    <div className={'crm-storage-report' + (report.ok ? ' is-ok' : ' is-bad')} role="status">
      <div className="crm-storage-report-head">
        <b>{report.ok ? 'Machinery storage is healthy' : 'Machinery storage needs attention'}</b>
        <button type="button" onClick={onDismiss} aria-label="Dismiss the storage report"><X size={13} /></button>
      </div>
      {report.ownerAction && <p className="crm-storage-fix"><b>Fix:</b> {report.ownerAction}</p>}
      <ul>
        {(report.checks || []).map((check, i) => (
          <li key={i} className={check.ok ? 'is-ok' : 'is-bad'}>
            <b>{check.ok ? 'Pass' : 'Fail'} — {check.name}</b>
            <span>{check.detail}</span>
            {check.fix && <span className="crm-storage-fix"><b>Fix:</b> {check.fix}</span>}
          </li>
        ))}
        {!(report.checks || []).length && <li className="is-bad"><b>No checks returned</b><span>{report.error || 'The diagnostic did not answer.'}</span></li>}
      </ul>
      <p className="crm-storage-note">Read-only diagnostic — nothing was changed.</p>
    </div>
  );
}

/**
 * read-only). This is the desk's own version of the nightly workflow's preflight:
 * it answers "is the table there, and does the catalogue show database rows or
 * the built-in fallback?" instead of leaving the owner with an empty table.
 */
async function machineryDoctor(token) {
  return call('/api/site-content?machinery=doctor', token);
}

/** Preview or confirm a machinery import. Preview writes nothing at all. */
async function machineryImport(step, body, token) {
  return call('/api/site-content?import=machinery&step=' + encodeURIComponent(step), token, {
    method: 'POST', body: JSON.stringify(body)
  });
}

async function call(path, token, options = {}) {
  const res = await fetch(path, { ...options, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(options.headers || {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    // 2026-10-07: a refusal carries the receipt. A confirm that wrote nothing
    // answers 422 with `invalid` / `skipped` per row; throwing only body.error
    // threw that away, so "where did my machines go?" had no answer on screen.
    // The error keeps the whole body and describeImportOutcome() reads it.
    const err = new Error(body.error || 'Request failed');
    err.body = body;
    throw err;
  }
  return body;
}

/**
 * Turn one confirm (or refused confirm) response into a full account of what
 * happened to EVERY selected machine — the answer to "I selected many machines
 * and they were not listed".
 *
 * The server has always returned the reasons: `invalid` (failed validation:
 * unknown type, missing brand/model, bad ref), `skipped` (no dedupe key — not
 * enough detail to tell it apart) and `failed` (a database error). The desk
 * used to read only imported/updated/rePriced and then announce that the
 * selection was published, even when nothing had been written. This renders
 * the other side, per row, by name, with the reason the server gave.
 *
 * Pure, exported, and covered by scripts/machinery-receipt.test.jsx (rendered
 * against a stubbed API, and unit-tested against the exact body applyImport()
 * returns) so the receipt cannot drift from the API's shape.
 */
export function describeImportOutcome(out, selectedCount = null) {
  const body = out || {};
  const imported = Number(body.imported) || 0;
  const updated = Number(body.updated) || 0;
  const rePriced = Array.isArray(body.rePriced) ? body.rePriced : [];
  const skipped = Array.isArray(body.skipped) ? body.skipped : [];
  const invalid = Array.isArray(body.invalid) ? body.invalid : [];
  const failed = Array.isArray(body.failed) ? body.failed : [];
  const wrote = imported + updated;
  const missed = skipped.length + invalid.length + failed.length;
  // A row is named the way a person recognises it. A real stock number
  // (AR7-MC-014) is the best identifier there is; the placeholder every NEW
  // machine carries (AR7-MC-NEW) identifies nobody, so for a refusal the
  // brand/model the scraper read is used instead.
  const PLACEHOLDER_REF = 'AR7-MC-NEW';
  const described = row => row?.name || [row?.brand, row?.model].filter(Boolean).join(' ').trim();
  const name = row => {
    const ref = String(row?.ref || '').trim();
    const label = described(row);
    const realRef = ref && ref.toUpperCase() !== PLACEHOLDER_REF;
    if (realRef && label) return `${ref} · ${label}`;
    if (realRef) return ref;
    return label || ref || 'that machine';
  };

  const headline = [];
  if (imported) headline.push(`${imported} added`);
  if (updated) headline.push(`${updated} updated`);
  if (rePriced.length) headline.push(`${rePriced.length} re-priced`);
  if (!headline.length) headline.push('nothing written');

  const lines = [];
  for (const row of invalid) {
    const why = (row?.errors || []).map(e => e?.message).filter(Boolean).join('; ');
    lines.push({ kind: 'invalid', ref: name(row), why: why || 'failed validation' });
  }
  for (const row of skipped) lines.push({ kind: 'skipped', ref: name(row), why: row?.reason || 'not enough detail to tell this machine apart' });
  for (const row of failed) lines.push({ kind: 'failed', ref: name(row), why: row?.error || 'the database refused the write' });

  return {
    imported, updated, rePriced, skipped, invalid, failed,
    // The refused rows themselves, so the desk can point the operator at the
    // candidate that needs correcting rather than at every selected one.
    refused: [...invalid, ...skipped, ...failed],
    wrote, missed, selectedCount,
    headline: headline.join(', '),
    lines,
    everythingWrote: wrote > 0 && missed === 0,
    partial: wrote > 0 && missed > 0,
    nothingWritten: wrote === 0,
    // The names the server refused, so the desk can offer an inline fix-up and
    // a re-confirm instead of making the operator re-scrape the source.
    refusedRefs: lines.map(l => String(l.ref).toUpperCase())
  };
}

/**
 * Which previewed candidates the server actually refused.
 *
 * The receipt names rows; this maps those names back onto the candidates still
 * on screen, so the inline fix-up editor opens on the machine that needs it and
 * not on the two that were written successfully. Matching is on the fields both
 * sides carry — brand/model when the refusal has them, a real stock number
 * otherwise. A refusal that identifies nothing (no brand, no model, no real
 * ref) can only mean "some of your selection", so every selected candidate is
 * offered the fix-up rather than none.
 *
 * @param {{machine: object, key: string}[]} candidateRows  the previewed rows
 * @param {Set<string>} selectedKeys                        the ones confirmed
 * @param {object[]} refusedRows                            outcome.refused
 */
export function refusedCandidateKeys(candidateRows, selectedKeys, refusedRows) {
  const selected = (candidateRows || []).filter(c => selectedKeys?.has?.(c.key));
  const rows = (refusedRows || []).filter(Boolean);
  const tokens = v => String(v || '').trim().toLowerCase();
  const identifiable = rows.filter(r => tokens(r.brand) || tokens(r.model) || tokens(r.name) ||
    (tokens(r.ref) && tokens(r.ref) !== 'ar7-mc-new'));
  if (!identifiable.length) return new Set(selected.map(c => c.key));
  const keys = new Set();
  for (const c of selected) {
    const m = c.machine || {};
    const hit = identifiable.some(r =>
      (tokens(r.brand) && tokens(r.brand) === tokens(m.brand)) ||
      (tokens(r.model) && tokens(r.model) === tokens(m.model)) ||
      (tokens(r.name) && tokens(r.name) === tokens(m.name)) ||
      (tokens(r.ref) && tokens(r.ref) !== 'ar7-mc-new' && tokens(r.ref) === tokens(m.ref)));
    if (hit) keys.add(c.key);
  }
  return keys;
}

/* ---------------------------------------------------------------------------
   Notification bell (2026-11-07). A live "needs attention" list computed from
   the records already loaded — no extra API call, no stored read-state:
     • tasks past or at their due date that are not done
     • brand-new leads, and leads whose follow-up date has arrived
     • sent quotes past their validity date
   Clicking an item jumps to the desk (and pre-fills the search where that
   pins the exact record). */
function CrmBell({ rows, go }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = e => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const today = new Date().toISOString().slice(0, 10);
  const items = useMemo(() => {
    const out = [];
    for (const t of rows.tasks || []) {
      if (t.status === 'done' || !t.due_date) continue;
      if (t.due_date > today) continue;
      out.push({
        key: 'task-' + t.id, Icon: CalendarClock, tone: t.due_date < today ? 'danger' : 'warn',
        text: t.title, sub: (t.due_date < today ? 'Overdue — was due ' : 'Due today — ') + t.due_date + (t.owner ? ' · ' + t.owner : ''),
        tab: 'tasks', q: t.title
      });
    }
    for (const l of rows.leads || []) {
      if (l.status === 'new') {
        out.push({
          key: 'lead-new-' + l.id, Icon: Users, tone: 'ok',
          text: 'New lead: ' + (l.name || 'Unnamed') + (l.country ? ' (' + l.country + ')' : ''),
          sub: (l.vehicle_interest || 'No vehicle named') + (l.source ? ' · via ' + l.source : ''),
          tab: 'leads', q: l.name
        });
      } else if (l.next_follow_up && l.next_follow_up <= today && !['won', 'lost', 'closed'].includes(String(l.status || ''))) {
        out.push({
          key: 'lead-fu-' + l.id, Icon: Clock3, tone: 'warn',
          text: 'Follow up ' + (l.name || 'lead'),
          sub: 'Planned for ' + l.next_follow_up + (l.assigned_to ? ' · ' + l.assigned_to : ''),
          tab: 'leads', q: l.name
        });
      }
    }
    for (const q of rows.quotes || []) {
      if (q.status !== 'sent' || !q.valid_until || q.valid_until > today) continue;
      out.push({
        key: 'quote-' + q.id, Icon: FileText, tone: 'danger',
        text: 'Quote ' + (q.quote_no || '') + ' past validity',
        sub: (q.customer_name || '') + ' · was valid until ' + q.valid_until,
        tab: 'quotes', q: q.quote_no
      });
    }
    return out;
  }, [rows, today]);
  return (
    <div className="crm-bell-wrap" ref={ref}>
      <button type="button" className={'crm-bell' + (open ? ' open' : '')} onClick={() => setOpen(v => !v)}
        aria-label={items.length ? items.length + ' items need attention' : 'Nothing needs attention'}
        aria-expanded={open} title="Needs attention: overdue tasks, new leads, expiring quotes">
        <Bell />
        {items.length > 0 && <i className="crm-bell-badge">{items.length > 9 ? '9+' : items.length}</i>}
      </button>
      {open && (
        <div className="crm-bell-panel" role="menu" aria-label="Needs attention">
          <div className="crm-bell-head"><b>Needs attention</b><span>{items.length === 0 ? 'All clear' : items.length + (items.length === 1 ? ' item' : ' items')}</span></div>
          {items.length === 0 ? (
            <div className="crm-bell-empty"><ShieldCheck /> No overdue tasks, no waiting leads, no expired quotes.</div>
          ) : items.slice(0, 12).map(it => (
            <button key={it.key} type="button" role="menuitem" className={'crm-bell-item tone-' + it.tone}
              onClick={() => { setOpen(false); go(it.tab, it.q); }}>
              <it.Icon />
              <span><b>{it.text}</b><small>{it.sub}</small></span>
              <ChevronRight />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Command palette (2026-11-07) — Ctrl/⌘+K anywhere in the CRM. Jump to any
   desk by name, or straight to a lead / customer / car: picking a record
   opens its desk with the search pre-filled to pin it. */
function CrmPalette({ onClose, rows, go }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const inputRef = useRef(null);
  useEffect(() => { setTimeout(() => inputRef.current?.focus(), 20); }, []);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = [];
    for (const [id, label, Icon] of tabs) {
      if (!needle || label.toLowerCase().includes(needle) || id.includes(needle)) {
        out.push({ key: 'tab-' + id, Icon, text: label, sub: 'Open desk', tab: id, q: '' });
      }
    }
    if (needle.length >= 2) {
      for (const l of rows.leads || []) {
        if (`${l.name} ${l.email} ${l.country} ${l.vehicle_interest}`.toLowerCase().includes(needle)) {
          out.push({ key: 'lead-' + l.id, Icon: Users, text: l.name, sub: 'Lead · ' + (l.vehicle_interest || l.country || ''), tab: 'leads', q: l.name });
        }
      }
      for (const c of rows.customers || []) {
        if (`${c.name} ${c.email} ${c.country}`.toLowerCase().includes(needle)) {
          out.push({ key: 'cust-' + c.id, Icon: UserRound, text: c.name, sub: 'Customer · ' + (c.country || ''), tab: 'customers', q: c.name });
        }
      }
      for (const v of rows.vehicles || []) {
        if (`${v.stock_no} ${v.make} ${v.model}`.toLowerCase().includes(needle)) {
          out.push({ key: 'veh-' + v.id, Icon: CarFront, text: [v.year, v.make, v.model].filter(Boolean).join(' '), sub: 'Inventory · ' + (v.stock_no || ''), tab: 'vehicles', q: v.stock_no || v.model });
        }
      }
    }
    return out.slice(0, 14);
  }, [q, rows]);
  useEffect(() => { setSel(0); }, [q]);
  const pick = it => { go(it.tab, it.q); onClose(); };
  const onKey = e => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s - 1, 0)); }
    else if (e.key === 'Enter' && list[sel]) { e.preventDefault(); pick(list[sel]); }
  };
  return (
    <div className="crm-palette-backdrop" onMouseDown={onClose} role="dialog" aria-modal="true" aria-label="Command palette">
      <div className="crm-palette" onMouseDown={e => e.stopPropagation()}>
        <label className="crm-palette-input">
          <Search />
          <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)} onKeyDown={onKey}
            placeholder="Jump to a desk, lead, customer or car…" aria-label="Command palette search" />
          <kbd>ESC</kbd>
        </label>
        <div className="crm-palette-list">
          {list.map((it, i) => (
            <button key={it.key} type="button" className={'crm-palette-item' + (sel === i ? ' active' : '')}
              onMouseEnter={() => setSel(i)} onClick={() => pick(it)}>
              <it.Icon />
              <span><b>{it.text}</b><small>{it.sub}</small></span>
              {sel === i && <CornerDownLeft />}
            </button>
          ))}
          {list.length === 0 && <div className="crm-palette-none">Nothing matches “{q.trim()}”.</div>}
        </div>
      </div>
    </div>
  );
}

export default function CrmApp() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState(() => deskFromHash().tab);
  // The merged cars panel keeps the two record sets as sub-tabs: CRM inventory
  // ('vehicles', /api/crm) and the website showroom ('listings', /api/site-content).
  const [carSub, setCarSub] = useState(() => deskFromHash().carSub);
  const [rows, setRows] = useState({});
  const [query, setQuery] = useState('');
  const [who, setWho] = useState(null);
  const [editor, setEditor] = useState(null);
  const [photoTarget, setPhotoTarget] = useState(null);
  const [galleryView, setGalleryView] = useState(null);
  const [notice, setNotice] = useState('');
  const [mobile, setMobile] = useState(false);
  // 2026-12-12: on a phone the sidebar is an off-canvas drawer. Escape has to
  // close it, the page behind it must not scroll while it is open (a drag on
  // the shade scrolled the dashboard under the menu), and the button that opens
  // it has to say so to a screen reader.
  useEffect(() => {
    if (!mobile) return;
    const onKey = e => { if (e.key === 'Escape') setMobile(false); };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [mobile]);
  const [perms, setPerms] = useState([]);
  const [syncing, setSyncing] = useState(false);
  const [openCustomer, setOpenCustomer] = useState(null);
  // Per-entity read failures, so an empty desk can say WHY it is empty.
  const [loadIssues, setLoadIssues] = useState({});
  // The storage diagnostic the desk can run itself (read-only, ?machinery=doctor).
  const [storageReport, setStorageReport] = useState(null);
  const [storageBusy, setStorageBusy] = useState(false);
  const [theme, setTheme] = useState(() => lsGet('ar7-crm-theme') || 'emerald');
  // Ctrl/⌘+K command palette — staff jump between 20+ desks all day.
  const [palette, setPalette] = useState(false);
  useEffect(() => {
    const onKey = e => {
      if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'k') { e.preventDefault(); setPalette(v => !v); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleThemeChange = newTheme => {
    setTheme(newTheme);
    lsSet('ar7-crm-theme', newTheme);
    document.documentElement.setAttribute('data-crm-theme', newTheme);
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-crm-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (DEMO) {
      setSession({ access_token: 'demo', user: { email: 'admin@ar7traders.com' } });
      setProfile({ full_name: 'Offline Administrator', role: 'admin' });
      setLoading(false);
      return;
    }
    if (!supabase) {
      setLoading(false);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, s) => setSession(s));
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    loadAll();
  }, [session]);

  // Legacy deep links and old bookmarks can still ask for the standalone
  // "Website cars" tab. Route them to the merged cars panel instead, with the
  // showroom sub-tab open.
  useEffect(() => {
    if (tab === 'listings') {
      setCarSub('listings');
      setTab('vehicles');
    }
  }, [tab]);

  // A hand-edited hash (or a same-document navigation to /crm#tasks) should
  // switch desks just like a refresh would.
  useEffect(() => {
    const onHash = () => {
      const want = deskFromHash();
      setTab(t => t === want.tab ? t : want.tab);
      setCarSub(s => s === want.carSub ? s : want.carSub);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Mirror the active desk into the URL hash (replaceState: no history spam),
  // so a refresh reopens exactly this desk. Counterpart of deskFromHash().
  useEffect(() => {
    try {
      const want = '#' + tab + (tab === 'vehicles' && carSub === 'listings' ? '/listings' : '');
      if (window.location.pathname.startsWith('/crm') && window.location.hash !== want) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search + want);
      }
      // The same desk name doubles as the device's "last desk", so even a
      // hashless /crm open (bookmark, header link) comes back here.
      lsSet('ar7-crm-desk', tab + (tab === 'vehicles' && carSub === 'listings' ? '/listings' : ''));
    } catch { /* tests/SSR or private mode */ }
  }, [tab, carSub]);

  async function loadAll() {
    setLoading(true);
    const keys = [...Object.keys(seed), ...SITE_ENTITIES, 'machinery'];
    try {
      if (DEMO) {
        const out = {};
        keys.forEach(k => out[k] = demoRead(k));
        setRows(out);
      } else {
        // Warm start (2026-11-11 owner report: "CRM takes long in loading the
        // data", renewed 2026-11-13): the device's previous load paints
        // immediately while fresh rows stream in behind it. Upgraded from a
        // single sessionStorage blob to per-entity localStorage records:
        // sessionStorage died with every new tab (so each morning was a cold
        // start), and one oversized entity used to abort the whole cache
        // write on the quota. Keyed by the signed-in email so no cache is
        // ever shown to a different account; 24h expiry so stale rows never
        // outlive a working day.
        const cachePrefix = 'ar7-crm-rows:' + (session?.user?.email || '') + ':';
        try { sessionStorage.removeItem('ar7-crm-rows:' + (session?.user?.email || '')); } catch { /* legacy blob */ }
        try {
          const warm = {};
          for (const k of keys) {
            const raw = lsGet(cachePrefix + k);
            if (!raw) continue;
            const { at, rows: cachedRows } = JSON.parse(raw);
            if (Date.now() - at < 24 * 3600 * 1000 && Array.isArray(cachedRows)) warm[k] = cachedRows;
            else try { localStorage.removeItem(cachePrefix + k); } catch {}
          }
          if (Object.keys(warm).length) setRows(v => (Object.keys(v).length ? v : warm));
        } catch { /* corrupt/absent cache: cold start */ }
        // Profile and the permission matrix ride in parallel — the matrix only
        // gates which flavour of the stock reads to ask for.
        const [me, matrix] = await Promise.all([
          api('me', session.access_token),
          call('/api/team?action=permissions', session.access_token).catch(() => perms)
        ]);
        setProfile(me);
        setPerms(matrix);
        // Staff who may edit stock read the full, uncached dealer list (so a
        // promotion shows immediately and delisted cars stay re-listable).
        // Everyone else keeps the public read, which is all they may see.
        const allStock = hasPerm(matrix, me?.role, 'site.write');
        const entries = await Promise.all(keys.map(async k => {
          try {
            const loaded = await api(k, session.access_token, {
              all: k === 'goonet' || k === 'machinery' ? allStock : undefined
            });
            // Machinery only: the bundled catalogue is on the public site, so
            // it belongs in the desk too (flagged until it is added).
            const value = k === 'machinery' ? withWebsiteCatalogue(loaded || []) : loaded;
            // Each desk fills the moment ITS rows arrive — one slow endpoint
            // no longer holds every other table hostage.
            setRows(v => ({ ...v, [k]: value }));
            return [k, value, null];
          } catch (e) {
            // A failed read used to be swallowed into `[]`, so the desk showed an
            // empty list with no reason — which is how "the machinery table was
            // never created in production" stayed invisible for weeks while the
            // nightly importer 500'd. The failure is kept (with the server's
            // stage/storage/ownerAction) and shown on the desk.
            return [k, [], describeLoadFailure(k, e)];
          }
        }));
        // Errors are reported per entity and survive the other entities loading.
        setLoadIssues(Object.fromEntries(entries.filter(([, , issue]) => issue).map(([k, , issue]) => [k, issue])));
        const loaded = Object.fromEntries(entries.map(([k, value]) => [k, value]));
        setRows(loaded);
        // Write-through, one entity at a time: a desk that fits is cached
        // even when a bigger one does not (quota), and a failed read (issue
        // set) never overwrites the last good cache with an empty list.
        for (const [k, value, issue] of entries) {
          if (issue) continue;
          try {
            const payload = JSON.stringify({ at: Date.now(), rows: value });
            if (payload.length <= 900 * 1024) lsSet(cachePrefix + k, payload);
            else localStorage.removeItem(cachePrefix + k);
          } catch { /* quota: this entity cold-starts next time */ }
        }
      }
    } catch (e) {
      setNotice(e.message);
    } finally {
      setLoading(false);
    }
  }

  // Add a bundled-catalogue machine (or every one of them) to the desk, so it
  // becomes a real, editable record. This is how a machine that is already
  // live on the website arrives in the desk.
  async function addMachinesToDesk(list) {
    const items = (Array.isArray(list) ? list : [list]).filter(Boolean);
    if (!items.length) return;
    if (items.length > 1 && !window.confirm(`Add ${items.length} website-catalogue machines to the desk?\n\nThey become normal records here — editable, republishable and deletable — and keep their place on the public catalogue.`)) return;
    let added = 0;
    const failed = [];
    for (const row of items) {
      try {
        await save('machinery', machineryCreatePayload(row), { quiet: true });
        added++;
      } catch (e) { failed.push(`${row.ref || row.name}: ${e.message}`); }
    }
    await loadAll();
    setNotice(failed.length
      ? `Added ${added} machine(s); ${failed.length} failed — ${failed[0]}`
      : `Added ${added} machine${added === 1 ? '' : 's'} from the website catalogue to the desk`);
  }

  // One-click stock sync (admin only): makes the public website's car list
  // match the latest seed. Cars not in the seed are hidden, never deleted.
  async function syncWebsiteStock() {
    if (DEMO) { setNotice('Stock sync needs the live database — it is disabled in offline mode.'); return; }
    const ok = window.confirm(
      'Sync the public website stock to the latest seed?\n\n' +
      'All seed cars (18 real showroom picks + the Goo-net imports) will be published with their photo galleries.\n' +
      'Cars imported by the Goo-net sync are left untouched. Any OTHER car not in the seed will be hidden (published=false — you can re-publish it later from this tab).'
    );
    if (!ok) return;
    setSyncing(true);
    try {
      const result = await call('/api/site-sync', session.access_token, { method: 'POST' });
      setNotice('Website stock synced: ' + (result.summary || 'done'));
      await loadAll();
    } catch (e) {
      setNotice(e.message);
    } finally {
      setSyncing(false);
    }
  }

  async function save(entity, data, { quiet = false } = {}) {
    try {
      if (DEMO) {
        const list = rows[entity] || [];
        const item = { ...data, id: data.id || crypto.randomUUID(), created_at: data.created_at || new Date().toISOString() };
        const next = data.id ? list.map(x => x.id === data.id ? item : x) : [item, ...list];
        demoWrite(entity, next);
        setRows(v => ({ ...v, [entity]: next }));
      } else {
        const result = await api(entity, session.access_token, { method: data.id ? 'PATCH' : 'POST', body: JSON.stringify(data) });
        setRows(v => ({ ...v, [entity]: data.id ? v[entity].map(x => x.id === result.id ? result : x) : [result, ...(v[entity] || [])] }));
      }
      setEditor(null);
      if (!quiet) setNotice('Saved successfully');
    } catch (e) {
      if (!quiet) setNotice(e.message);
      throw e;
    }
  }

  // Move an imported Goo-net car to the public website and/or CRM inventory.
  async function goonetAction(row, action, target) {
    if (!row?.id) return;
    const label = `${row.make || ''} ${row.model || ''} (${row.stock_no || row.goonet_id || ''})`.trim();
    const prettyTarget = target === 'listings' ? 'Website cars' : target === 'vehicles' ? 'Inventory' : 'both';
    if (action === 'promote') {
      if (!window.confirm(`Move ${label} to ${prettyTarget}? The car is copied there and marked as promoted so the importer does not re-import it.`)) return;
    }
    try {
      if (DEMO) {
        if (action === 'promote') {
          const promoted = { ...row };
          if (target === 'listings' || target === 'both') {
            const existing = (rows.listings || []).find(l => String(l.stock_no) === String(row.stock_no || row.goonet_id));
            const listing = {
              stock_no: row.stock_no || row.goonet_id, make: row.make, model: row.model, year: row.year,
              km: row.km, fuel: row.fuel || 'Petrol', body: row.body || 'SUV', price: row.price || '$15,000',
              image: row.image, images: row.images, grade: row.grade || '4.0', status: 'In Stock',
              location: row.location || 'Japan', tr: row.tr, drv: row.drv, eng: row.eng, seats: row.seats,
              col: row.col, st: row.st, published: true, sort_order: existing ? existing.sort_order : (rows.listings || []).length + 13
            };
            const nextL = existing ? (rows.listings || []).map(l => l.id === existing.id ? { ...existing, ...listing } : l) : [listing, ...(rows.listings || [])];
            demoWrite('listings', nextL);
            setRows(v => ({ ...v, listings: nextL }));
          }
          if (target === 'vehicles' || target === 'both') {
            const vehicle = { id: crypto.randomUUID(), stock_no: row.stock_no || row.goonet_id, make: row.make, model: row.model, year: row.year, price: row.price_usd || 0, vendor: 'Goo-net', cost_price: row.price_usd || 0, status: 'available', location: row.location || 'Japan', steering: row.st, colour: row.col, image: row.image, images: row.images };
            demoWrite('vehicles', [vehicle, ...(rows.vehicles || [])]);
            setRows(v => ({ ...v, vehicles: [vehicle, ...(v.vehicles || [])] }));
          }
          const before = String(row.promoted || 'none');
          // Read the flag as a token: 'both'.includes('listings') is false, so
          // a substring test would downgrade a car that is in both places.
          const wasOnSite = before === 'both' || before.includes('listings');
          const wasInInventory = before === 'both' || before.includes('vehicles');
          promoted.promoted = target === 'both' ? 'both'
            : target === 'vehicles' ? (wasOnSite ? 'both' : 'vehicles')
              : (wasInInventory ? 'both' : 'listings');
          const wasThere = target === 'vehicles' ? wasInInventory
            : target === 'listings' ? wasOnSite : before === 'both';
          const next = (rows.goonet || []).map(x => x.id === row.id ? promoted : x);
          demoWrite('goonet', next);
          setRows(v => ({ ...v, goonet: next }));
          setNotice(wasThere
            ? `${row.make} ${row.model} is already in ${prettyTarget} — its details were refreshed (offline)`
            : `Added ${row.make} ${row.model} to ${prettyTarget} (offline)`);
        } else if (action === 'delist') {
          const next = (rows.goonet || []).map(x => x.id === row.id ? { ...x, available: false, delisted_at: new Date().toISOString() } : x);
          demoWrite('goonet', next);
          setRows(v => ({ ...v, goonet: next }));
          setNotice(`Delisted ${label} (offline)`);
        }
        return;
      }
      // The action goes in the body AND the query string: the server reads
      // either, and the dev preview middleware only reads the query string.
      // `available` is what this press should END UP as — delist sends false,
      // re-list sends true. It used to always send false, so "Re-list" hid the
      // car instead of restoring it.
      const body = { action, id: row.id, target };
      if (action === 'delist') body.available = row.available === false;
      const r = await call('/api/goonet-stock?action=' + action, session.access_token, { method: 'POST', body: JSON.stringify(body) });
      // The server only reports success once the copy really landed, and it
      // says whether the car was already there. Take its verdict straight into
      // the row so the screen flips to "In inventory / On website" even before
      // the refresh comes back — and so a stale list cannot hide it.
      if (r.promoted) {
        setRows(v => ({ ...v, goonet: (v.goonet || []).map(x => x.id === row.id ? { ...x, promoted: r.promoted } : x) }));
      }
      if (action === 'promote' && r.results?.vehicles) {
        const addedVehicle = { ...row, stock_no: r.results.vehicles.stock_no || row.stock_no || row.goonet_id, status: 'available' };
        setRows(v => ({
          ...v,
          vehicles: (v.vehicles || []).some(x => String(x.stock_no) === String(addedVehicle.stock_no))
            ? (v.vehicles || []).map(x => String(x.stock_no) === String(addedVehicle.stock_no) ? { ...x, ...addedVehicle } : x)
            : [addedVehicle, ...(v.vehicles || [])]
        }));
      }
      if (action === 'promote' && r.results?.listings) {
        const addedListing = { ...row, stock_no: r.results.listings.stock_no || row.stock_no || row.goonet_id, published: true };
        setRows(v => ({
          ...v,
          listings: (v.listings || []).some(x => String(x.stock_no) === String(addedListing.stock_no))
            ? (v.listings || []).map(x => String(x.stock_no) === String(addedListing.stock_no) ? { ...x, ...addedListing } : x)
            : [addedListing, ...(v.listings || [])]
        }));
      }
      if (action === 'delist' && typeof r.available === 'boolean') {
        setRows(v => ({
          ...v,
          goonet: (v.goonet || []).map(x => x.id === row.id
            ? { ...x, available: r.available, delisted_at: r.available ? null : new Date().toISOString() }
            : x)
        }));
      }
      setNotice(r.message || 'Done');
      await loadAll();
    } catch (e) {
      setNotice(e.message);
    }
  }

  // Trigger one importer run (admin) or a read-only search preview — same
  // serverless handler the scheduled cron calls.
  async function runGoonetSync(maybeKeyword, opts = {}) {
    if (DEMO) { setNotice('The Goo-net importer needs the live database — disabled in offline mode.'); return null; }
    // The Run button passes its click event; only a real string is a keyword.
    const keyword = typeof maybeKeyword === 'string' ? maybeKeyword.trim() : '';
    const payload = {};
    if (keyword) payload.keyword = keyword;
    if (opts && typeof opts === 'object') {
      if (opts.preview) payload.preview = true;
      if (Array.isArray(opts.selectedIds)) payload.selectedIds = opts.selectedIds;
      if (opts.maxPriceJpy !== undefined && opts.maxPriceJpy !== null && opts.maxPriceJpy !== '') {
        payload.maxPriceJpy = Number(opts.maxPriceJpy);
      }
      if (opts.minPriceJpy !== undefined && opts.minPriceJpy !== null && opts.minPriceJpy !== '') {
        payload.minPriceJpy = Number(opts.minPriceJpy);
      }
      if (opts.sort) payload.sort = String(opts.sort);
      if (opts.limit) payload.limit = Number(opts.limit);
      // Per-car edits made in the preview: a price typed in the desk and the
      // photographs the operator kept. Keyed by goonet id; the server refuses
      // nothing here — the id has to match a car the preview actually showed.
      if (opts.catalogEdits && typeof opts.catalogEdits === 'object') payload.catalogEdits = opts.catalogEdits;
    }
    const hasPayload = Object.keys(payload).length > 0;
    setSyncing(true);
    try {
      const r = await call('/api/goonet-sync', session.access_token,
        { method: 'POST', ...(hasPayload ? { body: JSON.stringify(payload) } : {}) });
      if (r.preview) {
        const count = Array.isArray(r.candidates) ? r.candidates.length : 0;
        setNotice(r.blocked
          ? `Search preview blocked by goo-net — page ${r.page || '?'} gave ${r.cardsSeen ?? 0} card(s). Nothing imported.`
          : (r.note || `Preview ready — ${count} car(s) matched. Deselect any unwanted car before importing.`));
        return r;
      }
      const skipped = r.skipped?.length ? ` · skipped ${r.skipped.length}` : '';
      // The skip reasons ARE the diagnosis ("only 2 images (need 5+)",
      // "missing fields: fuel, body", "detail fetch failed"…). Show the first
      // few so a run that imported nothing explains itself right here.
      const why = [];
      // Name the catalogue this run actually read: with more than one source a
      // report without it cannot be audited after the fact.
      if (r.source?.key) why.push('Source: ' + (r.source.label || r.source.key));
      if (r.watermarkRejected > 0) {
        why.push(`${r.watermarkRejected} car${r.watermarkRejected === 1 ? '' : 's'} refused: photographs carry a watermark or web address`);
      }
      if (r.note) why.push(r.note);
      if (r.skipped?.length) {
        const shown = r.skipped.slice(0, 3).join(' · ');
        why.push('Skipped: ' + shown + (r.skipped.length > 3 ? ` · +${r.skipped.length - 3} more` : ''));
      }
      const detail = why.length ? ' — ' + why.join(' — ') : '';
      // A blocked run must not read like a clean one: the report's own note
      // says the bookmark was held, so no pages were silently skipped.
      const label = r.keyword ? `Search "${r.keyword}"` : 'Importer run';
      setNotice(r.blocked
        ? `Importer blocked by goo-net — page ${r.page || '?'} gave ${r.cardsSeen ?? 0} card(s), nothing imported.${skipped} ${r.note || ''}`.trim()
        : `${label} finished — page ${r.page || '?'}: ${r.inserted} imported, ${r.delisted} delisted, ${r.promoted} promoted${skipped}${detail}`);
      await loadAll();
      return r;
    } catch (e) {
      // A failed crawl now carries a structured `failure` report. Render the
      // whole picture — which page, timeout vs blocked, what the relay did,
      // whether the relay runs keyless, and the suggested owner action — so
      // "This operation was aborted" never again stands alone as the answer.
      const f = e.body?.failure;
      setNotice(f ? [
        '⚠ ' + e.message,
        `Direct: ${f.timedOut ? 'timed out' : f.directStatus ? 'HTTP ' + f.directStatus : (f.directError || 'failed')}${f.retried ? ` (retried ${f.retryCount || 1}×)` : ''}`,
        `Relay: ${f.relayAttempted ? (f.relayError || (f.relayStatus ? 'HTTP ' + f.relayStatus : 'failed')) : 'not attempted'} · key ${f.relayKey || '?'}`,
        f.fallbackTried ? `Fallback page 1: ${f.fallbackError || 'also failed'}` : null,
        f.failCount > 1 ? `This page has failed ${f.failCount} run(s) in a row.` : null
      ].filter(Boolean).join(' — ') : '⚠ ' + e.message);
      return null;
    } finally {
      setSyncing(false);
    }
  }

  // Copy the stored parser diagnostic — the 2 KB markup sample goo-net served
  // on the last blocked / parse-miss run (site_settings.goonet_parsemiss_sample,
  // served by GET /api/goonet-stock?action=diag). Pasting that exact markup is
  // how scripts/goonet-core.mjs gets fixed against what the site really sent.
  async function copyGoonetDiag() {
    if (DEMO) { setNotice('The parser diagnostic needs the live database — disabled in offline mode.'); return; }
    try {
      const r = await call('/api/goonet-stock?action=diag', session.access_token);
      if (!r.sample) { setNotice('No parser diagnostic stored — the importer last read the page successfully.'); return; }
      // The importer's job is to turn bytes into Japanese. When it fails, the
      // person reading this needs to see WHICH ENCODING those bytes were read
      // as, where that decision came from, and whether the failure was "no card
      // markup at all" or "structured data only" — otherwise a mojibake page
      // and a DOM change look identical in a bug report.
      const text = 'Goo-net parser diagnostic (saved ' + (r.saved_at || '?') + ')\n'
        + 'page: ' + (r.page || '?') + ' · read via ' + (r.via || '?') + ' · run: ' + (r.run || 'parseMiss') + '\n'
        + 'encoding: ' + (r.charset || 'not reported') + ' (from ' + (r.charset_source || '?') + ')'
        + (r.content_type ? ' · content-type: ' + r.content_type : '')
        + ' · U+FFFD replacements: ' + (r.replacements ?? 0) + '\n'
        + 'read: ' + (r.bytes ?? '?') + ' bytes → ' + (r.chars ?? '?') + ' characters'
        + ' · car links: ' + (r.spread_links ?? '?') + ' (' + (r.dom_car_links ?? 0) + ' in markup, '
        + (r.structured_cars ?? 0) + ' in structured data)\n'
        + 'sample: ' + (r.sample_kind || 'head')
        + (r.dom_card_found ? ' — a real markup card was found' : ' — no markup card was found') + '\n\n'
        + '--- markup sample (2 KB) ---\n' + r.sample;
      await navigator.clipboard.writeText(text);
      setNotice('Parser diagnostic copied — paste it where the parser fix is tracked.');
    } catch (e) {
      setNotice(e.message);
    }
  }

  // Reset the Goo-net crawler bookmark back to page 1 (admin only). The next
  // "Run import now" then re-crawls from the first listing page instead of the
  // page where the crawler last stopped.
  async function resetGoonetBookmark() {
    if (DEMO) { setNotice('The Goo-net bookmark reset needs the live database — disabled in offline mode.'); return; }
    if (!window.confirm('Reset the Goo-net importer bookmark to page 1?\n\nAlready-imported cars are skipped automatically, so no duplicates are created. Use this when the bookmark is stuck on an old page or the search URL changed.')) return;
    try {
      const r = await call('/api/goonet-stock?action=reset_bookmark', session.access_token, { method: 'POST', body: JSON.stringify({ action: 'reset_bookmark' }) });
      setNotice(r.message || 'Bookmark reset to page 1.');
    } catch (e) {
      setNotice(e.message);
    }
  }

/**
 * Publish or unpublish one machine. Every machine is listed by default, so
 * this is the deliberate act of taking one down (or putting it back) rather
 * than an approval step — and it is recorded, so the Published by column
 * always says who did it.
 */
  async function publishMachine(row, published) {
    const action = published ? 'publish' : 'unpublish';
    const label = row.ref || [row.brand, row.model].filter(Boolean).join(' ') || 'machine';
    const prompt = published
      ? `Publish ${label} on the public machinery catalogue? The current record and rights-cleared photos will become visible.`
      : `Unpublish ${label}? It will be removed from the public machinery catalogue and sitemap; its canonical record is kept for later editing or republishing.`;
    if (!window.confirm(prompt)) return;
    try {
      if (DEMO) {
        const next = (rows.machinery || []).map(x => x.id === row.id
          ? { ...x, published, published_by_name: published ? (profile?.full_name || 'You') : null }
          : x);
        demoWrite('machinery', next);
        setRows(v => ({ ...v, machinery: next }));
      } else {
        const updated = await machineryAction(action, row.id, session.access_token);
        setRows(v => ({ ...v, machinery: (v.machinery || []).map(x => x.id === row.id ? updated : x) }));
      }
      await loadAll();
      setNotice(published
        ? `${label} is published. Canonical machinery data refreshed.`
        : `${label} is unpublished and excluded from public catalogue/sitemap. Canonical record refreshed.`);
    } catch (e) {
      setNotice(e.message);
    }
  }

  async function archiveMachine(row) {
    const label = row.ref || [row.brand, row.model].filter(Boolean).join(' ') || 'machine';
    if (!window.confirm(`Archive ${label}? This also unpublishes it from the public machinery catalogue. The record is retained and can be reviewed later.`)) return;
    try {
      if (DEMO) {
        const next = (rows.machinery || []).map(x => x.id === row.id
          ? { ...x, published: false, status: 'Archived', published_by_name: null }
          : x);
        demoWrite('machinery', next);
        setRows(v => ({ ...v, machinery: next }));
      } else {
        const updated = await machineryAction('archive', row.id, session.access_token);
        setRows(v => ({ ...v, machinery: (v.machinery || []).map(x => x.id === row.id ? updated : x) }));
      }
      await loadAll();
      setNotice(`${label} archived and removed from the public catalogue. Canonical record refreshed.`);
    } catch (e) {
      setNotice(e.message);
    }
  }

  async function savePhotos(entity, row, photos) {
    const updated = { ...row, images: photos, image: photos[0] || row.image || '' };
    try {
      if (DEMO) {
        const list = rows[entity] || [];
        const next = list.map(x => x.id === row.id ? updated : x);
        demoWrite(entity, next);
        setRows(v => ({ ...v, [entity]: next }));
      } else {
        await api(entity, session.access_token, { method: 'PATCH', body: JSON.stringify(updated) });
        setRows(v => ({ ...v, [entity]: (v[entity] || []).map(x => x.id === row.id ? updated : x) }));
      }
      setNotice(entity === 'machinery'
        ? `Updated photos for ${row.ref || [row.brand, row.model].filter(Boolean).join(' ') || 'machine'}${photos.some(p => p && !String(p.rights || '').trim()) ? ' — some photos still need a basis recorded' : ''}`
        : `Updated photos for ${row.make || ''} ${row.model || row.stock_no || 'vehicle'}`);
      setPhotoTarget(null);
    } catch (e) {
      setNotice(e.message);
    }
  }

  async function remove(entity, row) {
    if (!row?.id) return;
    const label = row.name || row.title || row.ref || [row.brand, row.model].filter(Boolean).join(' ') || row.stock_no || row.quote_no || row.tracking_no || 'this record';
    const direct = (profile?.role || '') === 'admin' || hasPerm(perms, profile?.role, 'delete.direct');
    if (!confirm(direct ? `Delete ${label}? This cannot be undone.`
      : `Request approval to delete ${label}? An administrator must approve it.`)) return;
    try {
      if (DEMO) {
        const next = (rows[entity] || []).filter(x => x.id !== row.id);
        demoWrite(entity, next);
        setRows(v => ({ ...v, [entity]: next }));
      } else {
        const r = await api(entity, session.access_token, { method: 'DELETE', id: row.id });
        if (r && r.pending) {
          setEditor(null);
          setNotice('Sent to an administrator for approval.');
          return;
        }
        setRows(v => ({ ...v, [entity]: (v[entity] || []).filter(x => x.id !== row.id) }));
      }
      setEditor(null);
      setNotice('Record deleted');
    } catch (e) {
      setNotice(e.message);
    }
  }

  async function signOut() {
    if (DEMO) {
      location.assign('/');
      return;
    }
    await supabase.auth.signOut();
    setSession(null);
  }

  if (loading && !session) return <div className="crm-boot"><RefreshCw /><span>Loading AR7 CRM…</span></div>;
  if (!supabase && !DEMO) return <CrmSetup />;
  if (!session) return <CrmLogin />;

  // Fast inline updates from list views (status dropdowns, publish toggles).
  async function quickPatch(entity, row, patch) {
    try {
      if (DEMO) {
        const next = (rows[entity] || []).map(x => x.id === row.id ? { ...x, ...patch } : x);
        demoWrite(entity, next);
        setRows(v => ({ ...v, [entity]: next }));
      } else {
        const result = await api(entity, session.access_token, { method: 'PATCH', body: JSON.stringify({ ...row, ...patch }) });
        setRows(v => ({ ...v, [entity]: (v[entity] || []).map(x => x.id === result.id ? result : x) }));
      }
      setNotice('Updated');
    } catch (e) {
      setNotice(e.message);
    }
  }

  // Writing (and so deleting, directly or via an approval request) follows
  // the permission grid. This used to be a hard-coded `role !== 'viewer'`,
  // which showed Delete to roles the API would refuse — and hid it from a
  // role an admin had deliberately granted the right to.
  const canWrite = entity => hasPerm(perms, profile?.role, ENTITY_WRITE_PERM[entity] || 'leads.write');
  const SPECIAL = { calls: 'Call desk', wa: 'WhatsApp desk', prospects: 'Prospect radar', dashboard: 'Dashboard', activities: 'Activity log', team: 'Team & permissions', approvals: 'Approvals', settings: 'Website settings', accounts: 'Customer accounts', people: 'People & payroll', sourcing: 'Profit & sourcing', goonet: 'Japan car desk', machinery: 'Machinery desk', lhd: 'Chinese cars desk', seo: 'Growth studio', agents: 'Growth studio' };
  // The merged cars tab: one sidebar entry ('vehicles'), two record sets.
  // activeEntity picks which set the panel, the toolbar and the editor work on.
  const activeEntity = tab === 'vehicles' ? carSub : tab;
  const current = configs[activeEntity];
  const heading = tab === 'dashboard' ? 'Good day, ' + (profile?.full_name?.split(' ')[0] || 'Team') : (SPECIAL[tab] || current?.title || '');
  const data = rows[activeEntity] || [];
  const filtered = data.filter(x => JSON.stringify(x).toLowerCase().includes(query.toLowerCase()));

  return (
    <CurrencyProvider displayKey="ar7-crm-currency">
    <div className="crm-shell" data-crm-theme={theme}>
      <aside id="crm-sidebar" className={'crm-side ' + (mobile ? 'open' : '')} aria-label="Desk sections">
        <div className="crm-brand">
          <img width="46" height="29" src="/assets/ar7-mark-128.webp" alt="AR7"  loading="lazy" decoding="async"/>
          <div>
            <b>AR7 CRM</b>
            <small>COMMAND CENTER</small>
          </div>
          <button onClick={() => setMobile(false)} aria-label="Close menu" type="button"><X /></button>
        </div>
        <nav>
          {tabs.map(([id, label, I]) => (
            <button key={id} className={tab === id ? 'active' : ''} onClick={() => { setTab(id); setMobile(false); setQuery(''); }} type="button">
              <I />
              <span>{label}</span>
              {id === 'leads' && <em>{(rows.leads || []).filter(x => x.status === 'new').length}</em>}
              {id === 'vehicles' && (
                <span className="crm-nav-count" title={`${uniqueCarCount(rows.vehicles, rows.listings)} cars · ${(rows.vehicles || []).length} in CRM inventory · ${(rows.listings || []).length} on the website`}>
                  {uniqueCarCount(rows.vehicles, rows.listings)}
                </span>
              )}
              {id === 'goonet' && <span className="crm-nav-count">{(rows.goonet || []).filter(x => x.available !== false).length}</span>}
              {id === 'machinery' && <span className="crm-nav-count">{(rows.machinery || []).length}</span>}
            </button>
          ))}
        </nav>
        <div className="crm-staff-tools">
          <small>STAFF TOOLS</small>
          {/* 2026-11-08: one-click data backup — everything the desk has
              loaded, one dated JSON file. CSV per table stays on each tab. */}
          <button type="button" className="crm-backup-btn" title="Download every loaded table as one JSON backup file" onClick={() => exportAllJson(rows)}>
            <Download size={14} /> Data backup
          </button>
        </div>
        <div className="crm-user">
          <button className="crm-user-open" onClick={() => setWho({ self: true })} title="Edit your profile" type="button">
            <span>{(profile?.full_name || session.user?.email || 'AR7').slice(0, 2).toUpperCase()}</span>
            <div>
              <b>{profile?.full_name || session.user?.email}</b>
              <small>{pretty(profile?.role || 'admin')}</small>
            </div>
            <UserCog size={15} />
          </button>
          <button className="crm-user-out" onClick={signOut} title="Sign out" aria-label="Sign out" type="button"><LogOut /></button>
        </div>
      </aside>

      {mobile && <div className="crm-side-shade" aria-hidden="true" onClick={() => setMobile(false)} />}

      <main className="crm-main">
        <header className="crm-top">
          <button
            className="crm-menu"
            onClick={() => setMobile(true)}
            aria-label="Open the desk menu"
            aria-expanded={mobile}
            aria-controls="crm-sidebar"
            type="button"
          ><Menu /></button>
          <div className="crm-top-title">
            <small>AR7 TRADERS / {tab.toUpperCase()}</small>
            <h1>{heading}</h1>
          </div>

          <div className="crm-top-controls">
            <CrmCurrencyPicker />
            <div className="crm-theme-switcher" title="Choose CRM color theme">
              <button
                className={`theme-pill ${theme === 'emerald' ? 'active' : ''}`}
                onClick={() => handleThemeChange('emerald')}
                title="Emerald Luxury Dark Theme"
               type="button">
                <Sparkles size={13} />
                <span>Emerald</span>
              </button>
              <button
                className={`theme-pill ${theme === 'dark' ? 'active' : ''}`}
                onClick={() => handleThemeChange('dark')}
                title="Obsidian Carbon Dark Theme"
               type="button">
                <Moon size={13} />
                <span>Midnight</span>
              </button>
              <button
                className={`theme-pill ${theme === 'light' ? 'active' : ''}`}
                onClick={() => handleThemeChange('light')}
                title="Porcelain Light Theme"
               type="button">
                <Sun size={13} />
                <span>Light</span>
              </button>
            </div>

            <button type="button" className="crm-kbtn" onClick={() => setPalette(true)} title="Command palette (Ctrl+K)" aria-label="Open command palette">
              <Search /><kbd>Ctrl K</kbd>
            </button>
            <CrmBell rows={rows} go={(t, q) => { setTab(t); setQuery(q || ''); }} />
            <div className="crm-live"><i /> LIVE OPS</div>
            <a className="crm-site" href="/" title="Return to public website">Website <ChevronRight /></a>
          </div>
        </header>

        {notice && (
          <div className={'crm-notice' + (NOTICE_IS_ERROR(notice) ? ' crm-notice-error' : '')} role="button" tabIndex={0} aria-label="Dismiss this notice" onClick={() => setNotice('')} onKeyDown={KEY_ACTIVATE(() => setNotice(''))}>
            <span>{notice}</span>
            <X size={15} />
          </div>
        )}

        {tab === 'dashboard' ? (
          <Dashboard rows={rows} setTab={setTab} onOpenPhotos={car => setGalleryView(car)} onManagePhotos={(entity, car) => setPhotoTarget({ entity, row: car })} />
        ) : tab === 'calls' ? (
          <CallDeskView
            leads={rows.leads || []}
            activities={rows.activities || []}
            canWrite={canWrite('leads')}
            quickPatch={(row, patch) => quickPatch('leads', row, patch)}
            aiAssist={canWrite('leads') ? row => call('/api/crm?entity=leads&ai=assist', session.access_token, { method: 'POST', body: JSON.stringify({ id: row.id }) }) : null}
            notify={setNotice}
          />
        ) : tab === 'wa' ? (
          <WaDeskView
            token={DEMO ? null : session.access_token}
            canWrite={canWrite('wa')}
            canToggleAuto={hasPerm(perms, profile?.role, 'settings.write')}
            notify={setNotice}
            stock={rows.listings || []}
            machinery={withWebsiteCatalogue(rows.machinery || [])}
          />
        ) : tab === 'prospects' ? (
          <ProspectsView
            rows={rows.prospects || []}
            canWrite={canWrite('prospects')}
            canLead={canWrite('leads')}
            notify={setNotice}
            quickPatch={(row, patch) => quickPatch('prospects', row, patch)}
            onAdd={payload => save('prospects', payload)}
            onScan={DEMO ? null : async (url, country) => {
              const r = await call('/api/crm?entity=prospects&ai=scan', session.access_token, { method: 'POST', body: JSON.stringify({ url, country: country || undefined }) });
              if (r.prospects?.length) setRows(v => ({ ...v, prospects: [...r.prospects, ...(v.prospects || [])] }));
              return r;
            }}
            onConvert={async p => {
              const payload = {
                name: p.company || 'Prospect', email: (p.emails || [])[0] || '', phone: (p.phones || [])[0] || '',
                country: p.country || '', vehicle_interest: 'Used-car import stock (B2B)', source: 'Prospecting',
                status: 'new'
              };
              await save('leads', payload, { quiet: true });
              await quickPatch('prospects', p, { status: 'converted' });
              setNotice(`${payload.name} is now a lead — find them in Leads and the Call desk.`);
            }}
          />
        ) : tab === 'activities' ? (
          <ActivityView rows={rows.activities || []} />
        ) : tab === 'team' ? (
          <TeamView token={session.access_token} authUser={session.user} profile={profile} perms={perms} setPerms={setPerms} notify={setNotice} onEdit={m => setWho({ member: m })} />
        ) : tab === 'approvals' ? (
          <ApprovalsView token={session.access_token} profile={profile} perms={perms} notify={setNotice} onChange={loadAll} />
        ) : tab === 'people' ? (
          <PeopleView token={session.access_token} profile={profile} perms={perms} notify={setNotice} />
        ) : tab === 'offers' ? (
          <OffersView token={session.access_token} profile={profile} perms={perms} notify={setNotice} rows={rows} onOpenSeo={() => setTab('seo')} />
        ) : tab === 'seo' || tab === 'agents' ? (
          // One Growth studio for both old tab ids. key={tab} remounts on a
          // deep link (goDesk('agents') from the Upgrade Advisor) so the hub
          // opens on the right view instead of whatever was left open.
          <GrowthHub
            key={tab}
            token={session.access_token}
            canPublish={hasPerm(perms, profile?.role, 'site.write')}
            canPromote={hasPerm(perms, profile?.role, 'settings.write')}
            canWrite={hasPerm(perms, profile?.role, 'site.write')}
            notify={setNotice}
            goDesk={setTab}
            liveCars={rows.listings || []}
            initialView={tab === 'agents' ? 'agents' : 'start'}
          />
        ) : tab === 'guardian' ? (
          <GuardianView notify={setNotice} onOpenSeo={() => setTab('seo')} />
        ) : tab === 'settings' ? (
          <SettingsView token={session.access_token} profile={profile} perms={perms} notify={setNotice} />
        ) : tab === 'accounts' ? (
          openCustomer ? (
            <CustomerAccount token={session.access_token} profile={profile} perms={perms} customerId={openCustomer} onBack={() => setOpenCustomer(null)} notify={setNotice} listings={rows.listings || []} />
          ) : (
            <AccountsList customers={rows.customers || []} onOpen={setOpenCustomer} />
          )
        ) : tab === 'sourcing' ? (
          <SourcingView rows={rows.vehicles || []} onOpenInventory={() => setTab('vehicles')} />
        ) : tab === 'lhd' ? (
          // token/notify do not exist in this component's scope — passing them
          // threw a ReferenceError on render, which the boot boundary turned
          // into "The page failed to load" for the whole CRM. Every other view
          // here reads session.access_token and setNotice for the same reason.
          <LhdDesk
            token={session.access_token}
            notify={setNotice}
            isAdmin={profile?.role === 'admin' || hasPerm(perms, profile?.role, 'site.write')}
          />
        ) : tab === 'goonet' ? (
          <GoonetStockView
            token={session.access_token}
            rows={rows.goonet || []}
            profile={profile}
            notify={setNotice}
            onEdit={data => setEditor({ entity: 'goonet', data })}
            onDelete={canWrite('goonet') ? row => remove('goonet', row) : null}
            onManagePhotos={row => setPhotoTarget({ entity: 'goonet', row })}
            onViewGallery={row => setGalleryView(row)}
            onPromote={(row, target) => goonetAction(row, 'promote', target)}
            onDelist={row => goonetAction(row, 'delist')}
            onRun={runGoonetSync}
            onResetBookmark={resetGoonetBookmark}
            onCopyDiag={copyGoonetDiag}
            onRefresh={loadAll}
            syncing={syncing}
            listings={rows.listings || []}
            vehicles={rows.vehicles || []}
          />
        ) : (
          <>
            {/* Machinery: paste a supplier link. Nothing is written until the
                operator has read the machine and pressed Import. */}
            {tab === 'machinery' && (
              <>
                {loadIssues.machinery && (
                  <MachineryStorageAlert
                    issue={loadIssues.machinery}
                    busy={storageBusy}
                    onDiagnose={async () => {
                      setStorageBusy(true);
                      try { setStorageReport(await machineryDoctor(session.access_token)); }
                      catch (e) { setStorageReport({ ok: false, error: e.message, ownerAction: e.body?.ownerAction || null }); }
                      finally { setStorageBusy(false); }
                    }}
                  />
                )}
                {storageReport && <MachineryDoctorReport report={storageReport} onDismiss={() => setStorageReport(null)} />}
                {canWrite('machinery') && !loadIssues.machinery?.writesBlocked && (rows.machinery || []).some(r => r._notInDesk) && (
                  <div className="crm-catalogue-bar">
                    <div>
                      <b>{(rows.machinery || []).filter(r => r._notInDesk).length} machines are live on the website from the built-in catalogue</b>
                      <small>They are not desk records yet. Add them to edit, photograph, unpublish or delete them — the public catalogue keeps showing them either way.</small>
                    </div>
                    <button type="button" className="crm-add" onClick={() => addMachinesToDesk((rows.machinery || []).filter(r => r._notInDesk))}>
                      <Plus size={14}/> Add all to the desk
                    </button>
                  </div>
                )}
                <MachineryImportPanel
                  token={session.access_token}
                  storageBlocked={!!loadIssues.machinery?.writesBlocked}
                  canWrite={canWrite('machinery')}
                  canSetDefault={hasPerm(perms, profile?.role, 'settings.write')}
                  machines={rows.machinery || []}
                  notify={setNotice}
                  onImported={loadAll}
                />
              </>
            )}
            {/* Merged cars panel: CRM inventory and the website showroom are
                two sub-tabs inside one screen. Both record sets stay separate
                underneath (/api/crm and /api/site-content) — only the view is
                merged. */}
            {tab === 'vehicles' && (
              <div className="crm-subtabs" role="tablist" aria-label="Choose between CRM inventory and the website showroom">
                <button
                  role="tab" type="button" aria-selected={carSub === 'vehicles'}
                  className={carSub === 'vehicles' ? 'active' : ''}
                  onClick={() => { setCarSub('vehicles'); setQuery(''); }}
                >
                  CRM inventory <em>{(rows.vehicles || []).length}</em>
                </button>
                <button
                  role="tab" type="button" aria-selected={carSub === 'listings'}
                  className={carSub === 'listings' ? 'active' : ''}
                  onClick={() => { setCarSub('listings'); setQuery(''); }}
                >
                  Website cars <em>{(rows.listings || []).length}</em>
                </button>
              </div>
            )}
            <div className="crm-page-head">
              <div><p>{current.subtitle}</p></div>
              <div className="crm-tools">
                <label>
                  <Search />
                  <input value={query} onChange={e => setQuery(e.target.value)} placeholder={'Search ' + (activeEntity === 'vehicles' ? 'inventory' : activeEntity === 'listings' ? 'website cars' : activeEntity) + '…'} />
                </label>
                {filtered.length > 0 && (
                  <button onClick={() => exportCsv(activeEntity, filtered)} title="Download these records as a CSV file" type="button">CSV</button>
                )}
                <button onClick={loadAll} title="Refresh records" type="button"><RefreshCw /></button>
                {activeEntity === 'listings' && profile?.role === 'admin' && (
                  <button
                    className="crm-sync"
                    onClick={syncWebsiteStock}
                    disabled={syncing}
                    title="Make the seed cars on the public website match the latest seed. Imported Japan-stock cars are never touched; other cars not in the seed are hidden, not deleted."
                   type="button">
                    <RefreshCw className={syncing ? 'crm-sync-spin' : ''} /> {syncing ? 'Syncing…' : 'Sync website stock'}
                  </button>
                )}
                <button className="crm-add" onClick={() => setEditor({ entity: activeEntity, data: {} })} type="button">
                  <Plus /> Add {activeEntity.slice(0, -1)}
                </button>
              </div>
            </div>
            <EntityView
              entity={activeEntity}
              rows={filtered}
              onEdit={canWrite(activeEntity) ? data => setEditor({ entity: activeEntity, data }) : null}
              onDelete={canWrite(activeEntity) ? row => remove(activeEntity, row) : null}
              onManagePhotos={canWrite(activeEntity) ? row => setPhotoTarget({ entity: activeEntity, row }) : null}
              onViewGallery={row => setGalleryView(row)}
              onQuickPatch={canWrite(activeEntity) ? (row, patch) => quickPatch(activeEntity, row, patch) : null}
              onAiAssist={activeEntity === 'leads' && canWrite('leads') ? row => call('/api/crm?entity=leads&ai=assist', session.access_token, { method: 'POST', body: JSON.stringify({ id: row.id }) }) : null}
              statusOptions={configs[activeEntity]?.statusOptions}
              query={query}
              onClearSearch={() => setQuery('')}
              onPublish={tab === 'machinery' && canWrite(activeEntity) ? row => publishMachine(row, true) : null}
              onUnpublish={tab === 'machinery' && canWrite(activeEntity) ? row => publishMachine(row, false) : null}
              onArchive={tab === 'machinery' && canWrite(activeEntity) ? archiveMachine : null}
              onAddToDesk={tab === 'machinery' && canWrite(activeEntity) ? row => addMachinesToDesk(row) : null}
            />
          </>
        )}
      </main>

      {who && (
        <ProfileModal who={who} token={session.access_token} authUser={session.user} profile={profile} perms={perms} notify={setNotice} onClose={() => setWho(null)} onChanged={loadAll} />
      )}

      {editor && (
        <Editor
          entity={editor.entity}
          data={editor.data}
          onClose={() => setEditor(null)}
          onSave={x => save(editor.entity, x)}
          onDelete={canWrite(editor.entity) && editor.data?.id ? () => remove(editor.entity, editor.data) : null}
          onDuplicate={editor.data?.id ? () => {
            const copy = { ...editor.data };
            delete copy.id; delete copy.created_at; delete copy.updated_at;
            if (copy.stock_no) copy.stock_no = copy.stock_no + '-COPY';
            if (copy.quote_no) copy.quote_no = copy.quote_no + '-COPY';
            setEditor({ entity: editor.entity, data: copy });
          } : null}
        />
      )}

      {photoTarget && (photoTarget.entity === 'machinery' ? (
        // Machinery photos carry a RIGHTS BASIS. The generic vehicle editor
        // saves bare URL strings, which the API would drop at render time for
        // having no recorded rights — so machinery gets its own editor.
        <MachineryPhotoManager
          row={photoTarget.row}
          onClose={() => setPhotoTarget(null)}
          onSave={photos => savePhotos('machinery', photoTarget.row, photos)}
        />
      ) : (
        <VehiclePhotoManager
          entity={photoTarget.entity}
          row={photoTarget.row}
          token={session?.access_token || null}
          onClose={() => setPhotoTarget(null)}
          onSave={photos => savePhotos(photoTarget.entity, photoTarget.row, photos)}
        />
      ))}

      {galleryView && (
        <VehicleGalleryModal
          row={galleryView}
          onClose={() => setGalleryView(null)}
          onManagePhotos={() => {
            const r = galleryView;
            setGalleryView(null);
            const inGoonet = (rows.goonet || []).some(x => x.id === r.id);
            const inVehicles = (rows.vehicles || []).some(x => x.id === r.id);
            setPhotoTarget({ entity: inGoonet ? 'goonet' : (inVehicles ? 'vehicles' : 'listings'), row: r });
          }}
        />
      )}

      {palette && (
        <CrmPalette
          onClose={() => setPalette(false)}
          rows={rows}
          go={(t, q) => { setTab(t); setQuery(q || ''); }}
        />
      )}
    </div>
    </CurrencyProvider>
  );
}

function CrmLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setError(error.message);
    setBusy(false);
  }

  return (
    <div className="crm-login">
      <div className="crm-login-visual">
        <img width="150" height="150" src="/assets/ar7-logo.png" alt="AR7 Traders"  loading="lazy" decoding="async"/>
        <div>
          <small>AR7 OPERATIONS</small>
          <h1>Every lead.<br />Every vehicle.<br /><em>One command center.</em></h1>
          <p>Secure sales, inventory photo management and export operations for the AR7 global team.</p>
        </div>
      </div>
      <form onSubmit={submit}>
        <div className="crm-login-mark"><ShieldCheck /><span>AUTHORIZED STAFF ACCESS</span></div>
        <h2>Welcome back.</h2>
        <p>Sign in with your verified AR7 staff account.</p>
        {error && <div className="crm-error">{error}</div>}
        <label>EMAIL<input type="email" value={email} onChange={e => setEmail(e.target.value)} required /></label>
        <label>PASSWORD<input type="password" value={password} onChange={e => setPassword(e.target.value)} required /></label>
        <button disabled={busy} type="submit">{busy ? 'Signing in…' : 'Sign in securely'} <ChevronRight /></button>
        <small>Protected by Supabase Auth · Admin, Sales, Logistics and Accounts</small>
      </form>
    </div>
  );
}

function CrmSetup() {
  return (
    <div className="crm-setup">
      <Database />
      <span>SUPABASE CONNECTION REQUIRED</span>
      <h1>CRM is ready to connect.</h1>
      <p>Add the Supabase environment variables in Vercel to activate secure authentication, persistent records and photo management.</p>
      <div>
        <code>VITE_SUPABASE_URL</code>
        <code>VITE_SUPABASE_ANON_KEY</code>
        <code>SUPABASE_SERVICE_ROLE_KEY</code>
      </div>
      <a href="/">Return to website</a>
    </div>
  );
}

function Dashboard({ rows, setTab, onOpenPhotos, onManagePhotos }) {
  const { fmt } = useCurrency();
  const leads = rows.leads || [];
  const quotes = rows.quotes || [];
  const shipments = rows.shipments || [];
  const tasks = rows.tasks || [];
  const vehicles = rows.vehicles || [];
  const listings = rows.listings || [];

  const pipeline = leads.filter(x => !['won', 'lost'].includes(x.status)).reduce((a, x) => a + (Number(x.budget) || 0), 0);
  const won = quotes.filter(x => x.status === 'accepted').reduce((a, x) => a + (Number(x.amount) || 0), 0);
  const openLeads = leads.filter(x => !['won', 'lost'].includes(x.status));
  const overdueLeads = openLeads.filter(x => isOverdue(x.next_follow_up));
  const overdueTasks = tasks.filter(x => x.status !== 'done' && isOverdue(x.due_date));
  const awaitingQuotes = quotes.filter(x => x.status === 'sent');

  // Calls by agent (2026-11): every outcome logged on the Call desk writes a
  // "Call logged — …" audit entry with the agent as actor, so the day's
  // calling effort can be read straight off the activity feed — no extra
  // table, no extra fetch. CALL_TARGET_PER_DAY is a soft benchmark, not a
  // quota stored anywhere.
  const activities = rows.activities || [];
  const agentCalls = (() => {
    const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
    const weekStart = Date.now() - 7 * 864e5;
    const by = {};
    activities.forEach(a => {
      if (!/^Call logged/.test(a.action || '')) return;
      const t = new Date(a.created_at).getTime();
      if (!(t >= weekStart)) return;
      const k = a.actor || 'Team';
      by[k] = by[k] || { today: 0, week: 0 };
      by[k].week += 1;
      if (t >= dayStart.getTime()) by[k].today += 1;
    });
    return Object.entries(by).sort((a, b) => b[1].today - a[1].today || b[1].week - a[1].week);
  })();

  return (
    <div className="crm-dashboard">
      {(overdueLeads.length > 0 || overdueTasks.length > 0 || awaitingQuotes.length > 0) && (
        <div className="crm-alerts">
          <div className="crm-alerts-head">
            <ShieldAlert />
            <b>Action needed</b>
            <small>{overdueLeads.length + overdueTasks.length + awaitingQuotes.length} item(s) waiting on the team</small>
          </div>
          <div className="crm-alerts-grid">
            {overdueLeads.length > 0 && (
              <button onClick={() => setTab('leads')} type="button">
                <b>{overdueLeads.length} overdue follow-up{overdueLeads.length > 1 ? 's' : ''}</b>
                <small>{overdueLeads.slice(0, 2).map(x => x.name).join(', ')}{overdueLeads.length > 2 ? '…' : ''}</small>
              </button>
            )}
            {overdueTasks.length > 0 && (
              <button onClick={() => setTab('tasks')} type="button">
                <b>{overdueTasks.length} overdue task{overdueTasks.length > 1 ? 's' : ''}</b>
                <small>{overdueTasks.slice(0, 2).map(x => x.title).join(', ')}{overdueTasks.length > 2 ? '…' : ''}</small>
              </button>
            )}
            {awaitingQuotes.length > 0 && (
              <button onClick={() => setTab('quotes')} type="button">
                <b>{awaitingQuotes.length} quote{awaitingQuotes.length > 1 ? 's' : ''} awaiting reply</b>
                <small>{fmt(awaitingQuotes.reduce((a, x) => a + (Number(x.amount) || 0), 0))} on the table</small>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="crm-kpis">
        {[
          [Users, 'Open leads', openLeads.length, leads.filter(x => x.status === 'new').length + ' new · ' + overdueLeads.length + ' overdue', 'trend-up'],
          [DollarSign, 'Pipeline value', fmt(pipeline), 'Across open opportunities', 'trend-gold'],
          [TrendingUp, 'Accepted quotes', fmt(won), quotes.filter(x => x.status === 'accepted').length + ' converted deals', 'trend-green'],
          [CarFront, 'Managed stock', vehicles.length + listings.length, vehicles.length + ' internal · ' + listings.length + ' website', 'trend-blue'],
          [Wallet, 'Stock profit potential', fmt(vehicles.filter(vehicleCost).reduce((a, v) => a + vehicleProfit(v), 0)), vehicles.filter(vehicleCost).length + ' vehicles with cost data', 'trend-green']
        ].map(([I, l, v, s, cls]) => (
          <article key={l} className={`kpi-card ${cls}`}>
            <i><I /></i>
            <span>{l}</span>
            <b>{v}</b>
            <small>{s}</small>
          </article>
        ))}
      </div>

      <div className="crm-dash-grid">
        <section className="crm-panel crm-pipeline">
          <div className="crm-panel-head">
            <div>
              <small>SALES PIPELINE</small>
              <h3>Lead conversion stages</h3>
            </div>
            <button onClick={() => setTab('leads')} type="button">View all leads <ChevronRight /></button>
          </div>
          <div className="pipeline-bars">
            {['new', 'qualified', 'proposal', 'negotiation'].map(status => {
              const list = leads.filter(x => x.status === status);
              const count = list.length;
              const totalVal = list.reduce((a, x) => a + (Number(x.budget) || 0), 0);
              return (
                <div key={status} className="pipeline-row">
                  <span>
                    <b>{pretty(status)}</b>
                    <em>{count} leads</em>
                  </span>
                  <i><u style={{ width: Math.max(10, (count / Math.max(1, leads.length)) * 100) + '%' }} /></i>
                  <small>{fmt(totalVal)}</small>
                </div>
              );
            })}
          </div>
        </section>

        <section className="crm-panel">
          <div className="crm-panel-head">
            <div>
              <small>FOLLOW UPS</small>
              <h3>Today & upcoming tasks</h3>
            </div>
            <button onClick={() => setTab('tasks')} type="button">
              {tasks.filter(x => x.status !== 'done' && String(x.due_date || '').slice(0, 10) === todayKey()).length} due today <ChevronRight />
            </button>
          </div>
          <div className="crm-task-list">
            {[...tasks].filter(x => x.status !== 'done')
              .sort((a, b) => String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')))
              .slice(0, 5).map(x => (
              <div key={x.id} className={isOverdue(x.due_date) ? 'overdue' : ''}>
                <i className={x.priority} />
                <span>
                  <b>{x.title}</b>
                  <small><Clock3 /> {date(x.due_date)} · {x.owner || 'Unassigned'}</small>
                </span>
                {isOverdue(x.due_date) ? <em className="crm-status overdue">Overdue</em> : <em className={'crm-status ' + statusClass(x.status)}>{pretty(x.status)}</em>}
              </div>
            ))}
            {!tasks.some(x => x.status !== 'done') && <div className="crm-dim">All clear — no open tasks.</div>}
          </div>
        </section>

        <section className="crm-panel">
          <div className="crm-panel-head">
            <div>
              <small>AUDIT TRAIL</small>
              <h3>Latest activity</h3>
            </div>
            <button onClick={() => setTab('activities')} type="button">Full log <ChevronRight /></button>
          </div>
          <div className="crm-task-list">
            {(rows.activities || []).slice(0, 5).map(a => (
              <div key={a.id}>
                <i className="activity-dot" />
                <span>
                  <b>{a.action}</b>
                  <small>{a.actor} · {new Date(a.created_at).toLocaleString()}</small>
                </span>
              </div>
            ))}
            {!(rows.activities || []).length && <div className="crm-dim">No activity recorded yet.</div>}
          </div>
        </section>

        <section className="crm-panel crm-span">
          <div className="crm-panel-head">
            <div>
              <small>FEATURED VEHICLE SHOWROOM & PHOTOS</small>
              <h3>Stock photo gallery preview</h3>
            </div>
            <button onClick={() => setTab('vehicles')} type="button">Inventory <ChevronRight /></button>
          </div>
          <div className="crm-quick-vehicle-grid">
            {(vehicles.length ? vehicles : listings).slice(0, 4).map(v => {
              const photos = extractPhotos(v);
              const cover = photos[0] || v.image || '/assets/ar7-mark-460.webp';
              return (
                <article key={v.id || v.stock_no} className="dash-car-card">
                  <div className="dash-car-img" role="button" tabIndex={0} aria-label="Open this vehicle's photos" onClick={() => onOpenPhotos && onOpenPhotos(v)} onKeyDown={KEY_ACTIVATE(() => onOpenPhotos && onOpenPhotos(v))}>
                    <img width="820" height="550" src={cover} alt={`${v.make} ${v.model}${v.year?` ${v.year}`:''}`}  loading="lazy" decoding="async"/>
                    <span className="dash-photo-pill"><Camera size={11} /> {photos.length} photos</span>
                    <em className={'crm-status ' + statusClass(v.status || 'available')}>{pretty(v.status || 'available')}</em>
                  </div>
                  <div className="dash-car-info">
                    <h4>{v.year} {v.make} {v.model}</h4>
                    <p><b>{fmt(v.price)}</b> · {v.location || 'Yokohama'}</p>
                    <div className="dash-car-actions">
                      <button onClick={() => onOpenPhotos && onOpenPhotos(v)} type="button"><Eye size={12} /> View</button>
                      <button onClick={() => onManagePhotos && onManagePhotos('vehicles', v)} type="button"><Camera size={12} /> Photos</button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section className="crm-panel crm-span">
          <div className="crm-panel-head">
            <div>
              <small>CALLING ACTIVITY</small>
              <h3>Calls by agent</h3>
            </div>
            <button onClick={() => setTab('calls')} type="button">Call desk <ChevronRight /></button>
          </div>
          {agentCalls.length === 0 ? (
            <p className="crm-agent-calls-empty">
              No calls logged in the last 7 days. Outcomes logged on the Call desk appear here per agent.
            </p>
          ) : (
            <div className="crm-agent-calls">
              {agentCalls.map(([name, c]) => (
                <div key={name} className="crm-agent-call-row">
                  <span>
                    <b>{name}</b>
                    <em>{c.week} this week</em>
                  </span>
                  <i><u className={c.today >= CALL_TARGET_PER_DAY ? 'is-hit' : ''} style={{ width: Math.min(100, (c.today / CALL_TARGET_PER_DAY) * 100) + '%' }} /></i>
                  <small>{c.today} / {CALL_TARGET_PER_DAY} today</small>
                </div>
              ))}
              <p className="crm-agent-calls-note">Target is {CALL_TARGET_PER_DAY} logged calls per agent per day.</p>
            </div>
          )}
        </section>

        <section className="crm-panel crm-span">
          <div className="crm-panel-head">
            <div>
              <small>LIVE LOGISTICS</small>
              <h3>Vehicles in transit across global ports</h3>
            </div>
            <button onClick={() => setTab('shipments')} type="button">Operations <ChevronRight /></button>
          </div>
          <div className="crm-shipment-grid">
            {shipments.map(x => (
              <article key={x.id}>
                <span>
                  <b>{x.tracking_no}</b>
                  <em className={'crm-status ' + statusClass(x.status)}>{pretty(x.status)}</em>
                </span>
                <h4>{x.vehicle}</h4>
                <p>{x.origin} <i /> {x.destination}</p>
                <div><u style={{ width: x.progress + '%' }} /></div>
                <small>
                  {x.vessel
                    ? <a className="crm-vessel-link" href={vesselTrackUrl(x.vessel)} target="_blank" rel="noreferrer" title="Live vessel position on VesselFinder (free AIS tracking)">{x.vessel} <ExternalLink size={10} /></a>
                    : '—'}
                  {' · ETA '}{date(x.eta)}
                </small>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

// Image fallback for the inventory views.
//
// A car uploaded before the 2026-10 WebP pass stores a `.jpg` photo path that
// no longer exists on disk, so the first thing to try is the sibling extension
// — imageFallback() swaps the src and marks the element. Only once that retry
// has also failed do we swap to the AR7 mark, instead of leaving a
// broken-image glyph.
//
// This is deliberately the CRM's only wiring for the retry: every <img loading="lazy" decoding="async"> in this
// file already carries this handler, so installing the document-level listener
// from src/image-fallback.js here as well would make the retry and the mark
// race (the listener fires first, and this handler would then jump straight to
// the mark before the sibling had a chance to load).
function imgFallback(e) {
  const el = e.currentTarget;
  if (el.dataset.fallbackApplied) return;
  if (!hasRetried(el)) { imageFallback(e); return; }
  el.dataset.fallbackApplied = '1';
  el.src = '/assets/ar7-mark-460.webp';
}

// ---------------------------------------------------------------------------
// Call desk — free cold calling for the owner and every agent (2026-11-11).
// ---------------------------------------------------------------------------
// HOW IT IS FREE: the desk never buys telephony. "Call" opens the agent's own
// phone dialler (tel:), "WhatsApp" opens a chat with the drafted message
// pre-filled (wa.me), "SMS" pre-fills a text (sms:) — the agent's existing
// phone plan or WhatsApp (free over data) carries the call. The AI writes the
// script and the messages; a HUMAN always speaks and presses send.
// Fully automated AI VOICE calls are deliberately absent: they require a paid
// telephony provider (Twilio and the like) and, in most target markets,
// consent rules for robocalls. The desk says so instead of pretending.
const CALL_OUTCOMES = [
  { id: 'no-answer', label: 'No answer', icon: PhoneOff, days: 1, hint: 'Follow-up moves to tomorrow.' },
  { id: 'voicemail', label: 'Left a message', icon: Voicemail, days: 2, hint: 'Follow-up moves 2 days out.' },
  { id: 'callback', label: 'Asked to call back', icon: PhoneForwarded, days: 1, hint: 'Pick the date below.' },
  { id: 'interested', label: 'Interested — quote now', icon: Check, status: 'qualified', days: 0, hint: 'Marked qualified, follow-up today.' },
  { id: 'not-interested', label: 'Not interested', icon: Ban, status: 'lost', hint: 'Marked lost.' }
];

// Message template library (2026-11-12). One click fills the WhatsApp/SMS
// link with the right message for the moment — no re-typing, no copy drift.
// Templates only reference facts already on the lead record; prices and
// stock claims stay in quotations where they are verified.
const CALL_TEMPLATES = [
  { id: 'intro', label: 'Introduction', text: l => `Hello ${firstNameOf(l)}! This is AR7 Traders in Japan about ${l.vehicle_interest || 'your vehicle enquiry'}. Is now a good moment for a quick chat?` },
  { id: 'missed', label: 'After no answer', text: l => `Hello ${firstNameOf(l)}, AR7 Traders (Japan) here — I tried calling about ${l.vehicle_interest || 'your vehicle enquiry'} but could not reach you. What time suits you for a quick call today or tomorrow?` },
  { id: 'options', label: 'Send options', text: l => `Hello ${firstNameOf(l)}! Good news — I have matching options for ${l.vehicle_interest || 'the vehicle you asked about'} ready to share, with photos and inspection grades. Shall I send them here on WhatsApp?` },
  { id: 'quote', label: 'Quote follow-up', text: l => `Hello ${firstNameOf(l)}, following up on the quotation we sent for ${l.vehicle_interest || 'your vehicle'}. Do you have any questions on the price or shipping to ${l.country || 'your port'}? Happy to adjust it.` },
  { id: 'reserve', label: 'Reserve / next step', text: l => `Hello ${firstNameOf(l)}! To reserve ${l.vehicle_interest || 'the vehicle'} before it goes back to auction, I can send the invoice and bank details today. Shall I proceed?` }
];
const firstNameOf = l => String(l?.name || '').trim().split(' ')[0] || 'there';

// Soft benchmark for the dashboard's calls-by-agent panel. Not a quota and
// not stored anywhere — just the line agents measure their day against.
const CALL_TARGET_PER_DAY = 10;

// Dialer provider (2026-11, owner request "call any number from the desk").
// HONEST: no legitimate service places free calls to ordinary phone numbers
// through an API — anyone promising that is reselling minutes or a scam. What
// the desk CAN do is open the calling app YOU already use, with the number
// pre-filled. The choice is a device preference (which app is installed on
// *this* computer/phone), so it lives in localStorage, not in the database.
// The custom template covers any VoIP/softphone/CRM dialer with a URL scheme
// — e.g. Zoiper (sip:), MicroSIP, Skype, Google Voice web, 3CX, Zadarma.
const DIALER_OPTIONS = [
  { id: 'tel', label: 'This device — default phone app (tel:)' },
  { id: 'sip', label: 'SIP softphone — Zoiper, MicroSIP, Linphone… (sip:)' },
  { id: 'skype', label: 'Skype (skype: — Skype credit rates apply)' },
  { id: 'gvoice', label: 'Google Voice web (US/CA accounts)' },
  { id: 'custom', label: 'Custom app link — any dialer with a URL scheme' },
];
const dialerPref = () => { try { return localStorage.getItem('ar7_dialer') || 'tel'; } catch { return 'tel'; } };
const dialerTemplate = () => { try { return localStorage.getItem('ar7_dialer_url') || ''; } catch { return ''; } };
function dialHref(phone) {
  const tel = String(phone || '').replace(/[^+\d]/g, '');
  switch (dialerPref()) {
    case 'sip': return 'sip:' + tel.replace('+', '');
    case 'skype': return 'skype:' + tel + '?call';
    case 'gvoice': return 'https://voice.google.com/u/0/calls?a=nc,' + encodeURIComponent(tel);
    case 'custom': {
      const t = dialerTemplate();
      // Only honest URL schemes; a template that is empty or tries something
      // like javascript: falls back to the plain phone app.
      if (!t || !/^[a-z][a-z0-9+.-]*:/i.test(t) || /^javascript:/i.test(t.trim())) return 'tel:' + tel;
      return t.includes('{number}') ? t.replace('{number}', encodeURIComponent(tel)) : t + encodeURIComponent(tel);
    }
    default: return 'tel:' + tel;
  }
}

// Free vessel tracking (2026-11): shipments already store the vessel name, so
// a VesselFinder search link gives live AIS position with no API key and no
// cost — same free-by-design rule as the Call desk's tel:/wa.me links.
const vesselTrackUrl = name => 'https://www.vesselfinder.com/vessels?name=' + encodeURIComponent(String(name || '').trim());

// Local-language template variants (2026-11). The library stays personalised
// from the lead record only — no price or stock claims in any language; those
// belong in verified quotations. The default language is picked from the
// lead's country, deliberately conservative: English stays the default where
// business runs in English (Kenya, Uganda, UAE, Qatar…) and the agent can
// switch any row by hand.
const TEMPLATE_LANGS = [
  { id: 'en', label: 'English' },
  { id: 'fr', label: 'Français' },
  { id: 'sw', label: 'Kiswahili' },
  { id: 'ur', label: 'Urdu (Roman)' },
  { id: 'ar', label: 'العربية' },
  { id: 'pt', label: 'Português' }
];
const COUNTRY_TEMPLATE_LANG = {
  'dr congo': 'fr', 'drc': 'fr', 'democratic republic of congo': 'fr', 'congo': 'fr',
  'burundi': 'fr', 'rwanda': 'fr', 'senegal': 'fr', 'ivory coast': 'fr', "côte d'ivoire": 'fr',
  'cameroon': 'fr', 'mali': 'fr', 'guinea': 'fr', 'benin': 'fr', 'togo': 'fr', 'madagascar': 'fr', 'djibouti': 'fr',
  'tanzania': 'sw',
  'pakistan': 'ur',
  'saudi arabia': 'ar', 'libya': 'ar', 'sudan': 'ar', 'yemen': 'ar', 'iraq': 'ar', 'jordan': 'ar',
  'mozambique': 'pt', 'angola': 'pt', 'brazil': 'pt'
};
const templateLangFor = l => COUNTRY_TEMPLATE_LANG[String(l?.country || '').trim().toLowerCase()] || 'en';
const TEMPLATE_TEXTS = {
  fr: {
    intro: l => `Bonjour ${firstNameOf(l)} ! Ici AR7 Traders au Japon, au sujet de ${l.vehicle_interest || 'votre demande de véhicule'}. Est-ce un bon moment pour un bref échange ?`,
    missed: l => `Bonjour ${firstNameOf(l)}, AR7 Traders (Japon) — j'ai essayé de vous appeler au sujet de ${l.vehicle_interest || 'votre demande de véhicule'} sans succès. Quel horaire vous conviendrait aujourd'hui ou demain ?`,
    options: l => `Bonjour ${firstNameOf(l)} ! Bonne nouvelle — j'ai des options correspondant à ${l.vehicle_interest || 'votre recherche'}, avec photos et rapports d'inspection. Puis-je vous les envoyer ici sur WhatsApp ?`,
    quote: l => `Bonjour ${firstNameOf(l)}, je fais suite au devis envoyé pour ${l.vehicle_interest || 'votre véhicule'}. Avez-vous des questions sur le prix ou l'expédition vers ${l.country || 'votre port'} ? Nous pouvons l'ajuster.`,
    reserve: l => `Bonjour ${firstNameOf(l)} ! Pour réserver ${l.vehicle_interest || 'le véhicule'} avant son retour aux enchères, je peux envoyer la facture et les coordonnées bancaires aujourd'hui. Puis-je procéder ?`
  },
  sw: {
    intro: l => `Habari ${firstNameOf(l)}! Hapa ni AR7 Traders kutoka Japani, kuhusu ${l.vehicle_interest || 'gari uliyoulizia'}. Je, huu ni wakati mzuri kuzungumza kidogo?`,
    missed: l => `Habari ${firstNameOf(l)}, AR7 Traders (Japani) — nilijaribu kukupigia simu kuhusu ${l.vehicle_interest || 'gari uliyoulizia'} lakini sikukupata. Wakati gani unakufaa leo au kesho?`,
    options: l => `Habari ${firstNameOf(l)}! Habari njema — nina magari yanayolingana na ${l.vehicle_interest || 'uliyoulizia'}, pamoja na picha na ripoti za ukaguzi. Nikutumie hapa WhatsApp?`,
    quote: l => `Habari ${firstNameOf(l)}, nafuatilia nukuu ya bei tuliyokutumia kwa ${l.vehicle_interest || 'gari yako'}. Una swali lolote kuhusu bei au usafirishaji hadi ${l.country || 'bandari yako'}? Tunaweza kurekebisha.`,
    reserve: l => `Habari ${firstNameOf(l)}! Ili kuhifadhi ${l.vehicle_interest || 'gari hii'} kabla haijarudi mnadani, naweza kukutumia ankara na maelezo ya benki leo. Niendelee?`
  },
  ur: {
    intro: l => `Assalam o alaikum ${firstNameOf(l)}! Ye AR7 Traders Japan se hai, ${l.vehicle_interest || 'aap ki gari ki enquiry'} ke baare mein. Kya abhi baat karne ka munasib waqt hai?`,
    missed: l => `Assalam o alaikum ${firstNameOf(l)}, AR7 Traders (Japan) — maine ${l.vehicle_interest || 'aap ki enquiry'} ke baare mein call ki thi magar raabta nahi ho saka. Aaj ya kal kis waqt call karun?`,
    options: l => `Assalam o alaikum ${firstNameOf(l)}! Khushkhabri — ${l.vehicle_interest || 'aap ki pasand'} se milti julti options tayyar hain, photos aur inspection grades ke saath. Yahin WhatsApp par bhej dun?`,
    quote: l => `Assalam o alaikum ${firstNameOf(l)}, ${l.vehicle_interest || 'aap ki gari'} ke liye bheji gayi quotation ka follow-up kar raha hun. Price ya ${l.country || 'aap ke port'} tak shipping par koi sawal ho to zaroor batayen.`,
    reserve: l => `Assalam o alaikum ${firstNameOf(l)}! ${l.vehicle_interest || 'gari'} ko auction mein wapas jaane se pehle reserve karne ke liye aaj hi invoice aur bank details bhej sakta hun. Ijazat hai?`
  },
  ar: {
    intro: l => `مرحباً ${firstNameOf(l)}! معك AR7 Traders من اليابان بخصوص ${l.vehicle_interest || 'استفسارك عن السيارة'}. هل هذا وقت مناسب لمكالمة قصيرة؟`,
    missed: l => `مرحباً ${firstNameOf(l)}، AR7 Traders (اليابان) — حاولت الاتصال بك بخصوص ${l.vehicle_interest || 'استفسارك'} دون رد. ما الوقت المناسب لك اليوم أو غداً؟`,
    options: l => `مرحباً ${firstNameOf(l)}! خبر سار — لدينا خيارات مطابقة لـ ${l.vehicle_interest || 'ما تبحث عنه'} مع الصور وتقارير الفحص. هل أرسلها لك هنا على واتساب؟`,
    quote: l => `مرحباً ${firstNameOf(l)}، بخصوص عرض السعر الذي أرسلناه لـ ${l.vehicle_interest || 'سيارتك'} — هل لديك أي استفسار عن السعر أو الشحن إلى ${l.country || 'ميناء بلدك'}؟ يسعدنا التعديل.`,
    reserve: l => `مرحباً ${firstNameOf(l)}! لحجز ${l.vehicle_interest || 'السيارة'} قبل عودتها إلى المزاد، يمكنني إرسال الفاتورة والتفاصيل البنكية اليوم. هل أتابع؟`
  },
  pt: {
    intro: l => `Olá ${firstNameOf(l)}! Aqui é a AR7 Traders no Japão, sobre ${l.vehicle_interest || 'o seu pedido de veículo'}. É um bom momento para uma conversa rápida?`,
    missed: l => `Olá ${firstNameOf(l)}, AR7 Traders (Japão) — tentei ligar sobre ${l.vehicle_interest || 'o seu pedido'} mas não consegui falar consigo. Que horário lhe convém hoje ou amanhã?`,
    options: l => `Olá ${firstNameOf(l)}! Boas notícias — tenho opções compatíveis com ${l.vehicle_interest || 'o que procura'}, com fotos e relatórios de inspeção. Posso enviar aqui pelo WhatsApp?`,
    quote: l => `Olá ${firstNameOf(l)}, dando seguimento à cotação enviada para ${l.vehicle_interest || 'o seu veículo'}. Tem alguma dúvida sobre o preço ou o envio para ${l.country || 'o seu porto'}? Podemos ajustar.`,
    reserve: l => `Olá ${firstNameOf(l)}! Para reservar ${l.vehicle_interest || 'o veículo'} antes de voltar ao leilão, posso enviar a fatura e os dados bancários hoje. Posso prosseguir?`
  }
};

// One lead's full story: every audit entry for it, newest first. The data is
// already on screen (the activities the CRM loads) — this just focuses it.
function LeadTimelineModal({ lead, activities, onClose }) {
  const entries = (activities || [])
    .filter(a => a.entity_type === 'lead' && String(a.entity_id) === String(lead.id))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const fmtWhen = iso => iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <div className="crm-modal-bg" onMouseDown={onClose}>
      <div className="crm-ai-modal crm-timeline-modal" onMouseDown={e => e.stopPropagation()}>
        <header>
          <div>
            <small><Clock3 size={13} /> LEAD TIMELINE</small>
            <h2>{lead.name || 'Lead'}</h2>
          </div>
          <button onClick={onClose} type="button" aria-label="Close"><X /></button>
        </header>
        <div className="crm-timeline-body">
          <p className="crm-timeline-facts">
            {[lead.country, lead.vehicle_interest, lead.source && `via ${lead.source}`,
              lead.budget && `budget $${Number(lead.budget).toLocaleString('en-US')}`,
              lead.assigned_to && `assigned to ${lead.assigned_to}`].filter(Boolean).join(' · ')}
          </p>
          <ul className="crm-timeline-list">
            {entries.map(entry => (
              <li key={entry.id} className={/^Call logged/.test(entry.action || '') ? 'is-call' : ''}>
                <span className="crm-timeline-dot" aria-hidden="true" />
                <div>
                  <b>{entry.action}</b>
                  <small>{entry.actor || 'System'} · {fmtWhen(entry.created_at)}</small>
                </div>
              </li>
            ))}
            <li className="is-created">
              <span className="crm-timeline-dot" aria-hidden="true" />
              <div><b>Lead received{lead.source ? ` from ${lead.source}` : ''}</b><small>{fmtWhen(lead.created_at)}</small></div>
            </li>
          </ul>
          {entries.length === 0 && <p className="crm-ai-note">No logged activity yet — outcomes you log on the Call desk will appear here.</p>}
        </div>
      </div>
    </div>
  );
}

function CallDeskView({ leads, activities = [], canWrite, quickPatch, aiAssist, notify }) {
  const [assist, setAssist] = useState(null);
  const [logFor, setLogFor] = useState(null);
  const [callbackDate, setCallbackDate] = useState('');
  const [logged, setLogged] = useState({});
  const [timelineFor, setTimelineFor] = useState(null);
  const [templateFor, setTemplateFor] = useState({});
  const [langFor, setLangFor] = useState({});
  // Quick dial (2026-11-13): the desk is a phone, not just a queue. Agents
  // can dial ANY number — a walk-in, a referral, a number off a business
  // card — through the same free channels, without creating a lead first.
  const [quickNo, setQuickNo] = useState('');
  // Which app the Call buttons open on THIS device (tel:/sip:/Skype/custom —
  // see DIALER_OPTIONS for the honest reasoning). Stored per device.
  const [dialer, setDialer] = useState(dialerPref());
  const [dialerUrl, setDialerUrl] = useState(dialerTemplate());
  const pickDialer = id => { setDialer(id); try { localStorage.setItem('ar7_dialer', id); } catch { /* private mode */ } };
  const saveDialerUrl = v => { setDialerUrl(v); try { localStorage.setItem('ar7_dialer_url', v); } catch { /* private mode */ } };
  // Live call copilot: free-form questions answered by the same assistant
  // that runs the public website chat — grounded in the live stock list and
  // site facts, no extra AI account. The agent asks mid-call and reads the
  // answer back; prices are confirmed by quotation, and the copilot says so.
  const [copOpen, setCopOpen] = useState(false);
  // Honest free-calling guide (2026-11-11 owner request): what can actually
  // call a SIM/landline for free, with each option's real limit stated.
  const [freeCallOpen, setFreeCallOpen] = useState(false);
  const [copilot, setCopilot] = useState([]);
  const [copQ, setCopQ] = useState('');
  const [copBusy, setCopBusy] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const plusDays = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const digits = p => String(p || '').replace(/\D/g, '');

  const queue = useMemo(() => {
    const stageRank = s => ({ new: 0, qualified: 1, proposal: 2, negotiation: 3 })[String(s || '').toLowerCase()] ?? 4;
    return [...(leads || [])]
      .filter(l => digits(l.phone).length >= 7)
      .filter(l => !['won', 'lost'].includes(String(l.status || '').toLowerCase()))
      .sort((a, b) => {
        const aDue = a.next_follow_up && a.next_follow_up <= today ? 0 : 1;
        const bDue = b.next_follow_up && b.next_follow_up <= today ? 0 : 1;
        return aDue - bDue || stageRank(a.status) - stageRank(b.status)
          || String(b.created_at || '').localeCompare(String(a.created_at || ''));
      });
  }, [leads, today]);
  const dueCount = queue.filter(l => l.next_follow_up && l.next_follow_up <= today).length;

  const openAssist = async lead => {
    if (!aiAssist) { notify('Your role cannot draft outreach — ask for the "Add / edit leads" permission.'); return; }
    setAssist({ lead, loading: true });
    try { setAssist({ lead, data: await aiAssist(lead) }); }
    catch (e) { setAssist({ lead, error: e.message || 'AI assist failed' }); }
  };

  // Free browser-to-browser voice call: open the agent side of a fresh room
  // and put the customer link on the clipboard, ready to paste into WhatsApp
  // or SMS. No telephony account, no per-minute cost (see src/webcall.jsx).
  const startWebCall = async lead => {
    const a = () => Math.random().toString(36).slice(2, 6);
    const room = 'ar7-' + a() + a();
    const link = location.origin + '/call/' + room;
    let copied = true;
    try { await navigator.clipboard.writeText(link); } catch { copied = false; }
    window.open('/call/' + room, '_blank', 'noopener');
    notify(copied
      ? `Web call room opened — the invite link is on your clipboard. Paste it to ${lead?.name || 'the customer'} on WhatsApp or SMS; they join free from their browser.`
      : `Web call room opened — share this link so they can join: ${link}`);
  };

  const logOutcome = async (lead, outcome) => {
    if (!canWrite) { notify('Your role cannot update leads.'); return; }
    const patch = { call_outcome: outcome.label };
    if (outcome.status) patch.status = outcome.status;
    if (outcome.id === 'callback') patch.next_follow_up = callbackDate || plusDays(1);
    else if (outcome.days !== undefined) patch.next_follow_up = plusDays(outcome.days);
    await quickPatch(lead, patch);
    setLogged(v => ({ ...v, [lead.id]: outcome.label }));
    setLogFor(null); setCallbackDate('');
  };

  // The message a row's WhatsApp/SMS links pre-fill — picked per lead from
  // the template library (defaults to the introduction).
  // The message language defaults from the lead's country (conservative map —
  // English wherever business runs in English) and the agent can override it
  // per row. A missing translation falls back to the English template.
  const waText = lead => {
    const tid = templateFor[lead.id] || 'intro';
    const lang = langFor[lead.id] || templateLangFor(lead);
    const localized = (TEMPLATE_TEXTS[lang] || {})[tid];
    if (localized) return localized(lead);
    return (CALL_TEMPLATES.find(t => t.id === tid) || CALL_TEMPLATES[0]).text(lead);
  };

  const askCopilot = async e => {
    e.preventDefault();
    const q = copQ.trim(); if (!q || copBusy) return;
    const history = copilot.slice(-8).map(m => ({ role: m.role, content: m.content }));
    setCopilot(v => [...v, { role: 'user', content: q }]); setCopQ(''); setCopBusy(true);
    try {
      const r = await fetch('/api/leads', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'chat', message: q, history })
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || 'The assistant is unavailable right now — try again in a moment.');
      setCopilot(v => [...v, { role: 'assistant', content: data.reply || '…' }]);
    } catch (err) { setCopilot(v => [...v, { role: 'assistant', content: err.message }]); }
    finally { setCopBusy(false); }
  };

  // Real call stats from the audit trail ("Call logged — …" entries), plus
  // outcomes logged this session that the activities list has not re-fetched.
  const callStats = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
    const calls = (activities || []).filter(a => /^Call logged/.test(a.action || ''));
    const sessionExtra = Object.keys(logged).length;
    return {
      today: calls.filter(a => String(a.created_at || '').slice(0, 10) === today).length + sessionExtra,
      week: calls.filter(a => String(a.created_at || '') >= weekAgo).length + sessionExtra
    };
  }, [activities, logged]);

  return (
    <div className="crm-call-desk">
      <div className="crm-call-explain">
        <p><b><PhoneCall size={14} /> Free calling, by design.</b> “Call” dials from <i>your</i> phone — or from any VoIP/softphone app you pick under Quick dial below — “WhatsApp” opens the chat with the first message pre-filled (free over data), “SMS” pre-fills a text, and <b>“Web call”</b> opens a free browser-to-browser voice room — send the customer the link and talk with no telephony subscription and no per-minute fees. <b>AI script</b> writes your talking points, objection answers and follow-up messages from the lead’s own enquiry and live stock; you speak, you press send. The ≈ clock shows the lead’s approximate local time so nobody gets a 3 a.m. call.</p>
        <p className="crm-hint">The desk learns from every call you log: outcomes reorder tomorrow’s queue, set the follow-up date and build each lead’s timeline, so the AI script always drafts from the up-to-date record. Fully automated AI <i>voice</i> calls need a paid telephony provider (e.g. Twilio) and robocall consent rules per country — this desk is honest about that and keeps humans on the line. Ask your developer to connect a provider if you ever want it.</p>
      </div>
      {(() => {
        const quickDigits = quickNo.replace(/\D/g, '');
        const quickTel = quickNo.replace(/[^+\d]/g, '');
        const ready = quickDigits.length >= 7;
        const guard = e => { if (!ready) { e.preventDefault(); notify('Type the full international number first, e.g. +254 711 223344.'); } };
        return (
          <div className="crm-call-log" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <b style={{ fontSize: '.82rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}><PhoneCall size={14} /> Quick dial</b>
            <input value={quickNo} onChange={e => setQuickNo(e.target.value)} placeholder="+254 711 223344 — call any number, no lead needed" aria-label="Phone number to dial" style={{ flex: '1 1 230px', minWidth: 170 }} />
            <a className="crm-call-act is-call" href={ready ? dialHref(quickNo) : '#'} onClick={guard}><PhoneCall size={14} /> Call</a>
            <a className="crm-call-act is-wa" href={ready ? 'https://wa.me/' + quickDigits : '#'} onClick={guard} target="_blank" rel="noreferrer"><MessageCircle size={14} /> WhatsApp</a>
            <a className="crm-call-act" href={ready ? 'sms:' + quickTel : '#'} onClick={guard}><Mail size={14} /> SMS</a>
            <button type="button" className="crm-call-act" onClick={() => startWebCall(null)} title="Free browser-to-browser voice room — opens your side and copies the invite link to share"><Headphones size={14} /> Web call</button>
            <span style={{ flexBasis: '100%', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <small style={{ opacity: .78 }}>Call buttons open:</small>
              <select className="crm-call-template" aria-label="Which app the Call buttons open on this device" value={dialer}
                onChange={e => pickDialer(e.target.value)}
                title="Device preference: which installed app the desk's Call buttons hand the number to. No provider offers truly free API calls to ordinary phone numbers — this opens YOUR app and YOUR plan/credit carries the call. WhatsApp and Web call stay free over data.">
                {DIALER_OPTIONS.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
              {dialer === 'custom' && (
                <input value={dialerUrl} onChange={e => saveDialerUrl(e.target.value)}
                  placeholder="URL scheme with {number} — e.g. sip:{number}@sip.my-voip.com"
                  aria-label="Custom dialer URL template" style={{ flex: '1 1 250px', minWidth: 180 }} />
              )}
              <small style={{ opacity: .6, flex: '1 1 220px' }}>Saved on this device only. If you use a VoIP app (Zoiper, 3CX, Zadarma…), every Call button opens it with the number filled in.</small>
            </span>
          </div>
        );
      })()}
      <div className="crm-call-log" style={{ display: 'block' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <b style={{ fontSize: '.82rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}><Phone size={14} /> Free ways to call a SIM or landline</b>
          <small style={{ opacity: .78, flex: '1 1 260px' }}>What is genuinely free in 2026 — and what each option's real limit is.</small>
          <button type="button" className="crm-call-act" onClick={() => setFreeCallOpen(o => !o)}>{freeCallOpen ? 'Hide' : 'Show options'}</button>
        </div>
        {freeCallOpen && (
          <ul style={{ margin: '10px 0 0', paddingLeft: 18, display: 'grid', gap: 7, fontSize: '.86rem' }}>
            <li><b>WhatsApp voice call — free, unlimited, any country.</b> The only truly free unlimited route, because it rides on data instead of the phone network. The customer needs WhatsApp (nearly every vehicle buyer has it). Use the WhatsApp button on any lead, then the phone icon inside the chat.</li>
            <li><b>Web call room — free, unlimited (built in).</b> The <i>Web call</i> button above opens a browser-to-browser voice room and copies an invite link; the customer taps it and talks free from any browser. Best when they have data but you don't have their WhatsApp.</li>
            <li><b>Google Voice — free unlimited calls to US &amp; Canada numbers only.</b> <a href="https://voice.google.com" target="_blank" rel="noreferrer">voice.google.com <ExternalLink size={10} /></a> — pick it in &ldquo;Call buttons open&rdquo; above and every Call button dials through it. Catch: signing up requires a US phone number; calls outside US/CA are billed per minute.</li>
            <li><b>Browser dialers for any country's SIM/landline — free but minutes-capped.</b> <a href="https://www.poptox.com" target="_blank" rel="noreferrer">PopTox <ExternalLink size={10} /></a>, <a href="https://www.ievaphone.com" target="_blank" rel="noreferrer">iEvaphone <ExternalLink size={10} /></a> and <a href="https://call2friends.com" target="_blank" rel="noreferrer">Call2Friends <ExternalLink size={10} /></a> call real numbers from the browser with no account — honest catch: roughly 1–5 ad-supported minutes per day, limited country coverage and variable quality. Fine for one quick callback, not for a day of desk work.</li>
            <li><b>The honest bottom line:</b> no cloud service offers unlimited free calls to arbitrary SIM/landline numbers — carriers charge for termination, so anyone promising it is reselling those caps above. For serious volume the cheap route is a pay-as-you-go SIP account (typically $0.01–0.05/min — Zadarma, CallCentric and similar), which plugs straight into the <i>SIP softphone</i> option above so every Call button uses it.</li>
          </ul>
        )}
      </div>
      <div className="crm-call-log" style={{ display: 'block' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <b style={{ fontSize: '.82rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}><Sparkles size={14} /> AI call copilot</b>
          <small style={{ opacity: .78, flex: '1 1 260px' }}>Ask anything mid-call — stock, shipping times, next steps. Answers come from your live inventory and site facts; prices are indicative until quoted.</small>
          <button type="button" className="crm-call-act is-ai" onClick={() => setCopOpen(o => !o)}>{copOpen ? 'Hide' : 'Open copilot'}</button>
        </div>
        {copOpen && (<>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: '32vh', overflowY: 'auto', margin: '8px 0 2px' }}>
            {!copilot.length && <small style={{ opacity: .7 }}>Try: “Which SUVs under $10,000 are in stock right now?” · “How long is shipping to Mombasa?” · “The customer says the price is too high — what do I say?”</small>}
            {copilot.map((m, i) => (
              <div key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '86%', background: m.role === 'user' ? 'rgba(47,158,104,.16)' : 'rgba(128,128,128,.13)', border: '1px solid rgba(128,128,128,.18)', borderRadius: 10, padding: '6px 10px', whiteSpace: 'pre-wrap', fontSize: '.88rem' }}>{m.content}</div>
            ))}
            {copBusy && <small style={{ opacity: .6 }}>Thinking…</small>}
          </div>
          <form onSubmit={askCopilot} style={{ display: 'flex', gap: 6 }}>
            <input value={copQ} onChange={e => setCopQ(e.target.value)} placeholder="Ask while you talk — e.g. “cheapest hybrid in stock?”" aria-label="Ask the call copilot" style={{ flex: 1 }} />
            <button type="submit" className="crm-call-act is-ai" disabled={copBusy || !copQ.trim()}><Send size={14} /> Ask</button>
          </form>
        </>)}
      </div>
      <div className="crm-call-stats" role="status">
        <span><b>{queue.length}</b> leads with a phone number to work</span>
        <span className={dueCount ? 'is-due' : ''}><b>{dueCount}</b> due or overdue today</span>
        <span><b>{callStats.today}</b> calls logged today</span>
        <span><b>{callStats.week}</b> this week</span>
      </div>
      {queue.length === 0 && (
        <div className="crm-empty"><PhoneCall /><h3>No leads in the queue — the phone still works</h3><p>Use <b>Quick dial</b> above to call, WhatsApp or SMS any number right now, and the <b>AI copilot</b> to answer stock questions while you talk. Leads with a phone number appear here automatically, overdue follow-ups first; won and lost leads are filtered out.</p></div>
      )}
      <ul className="crm-call-list">
        {queue.map(lead => {
          const overdue = lead.next_follow_up && lead.next_follow_up <= today;
          const wa = digits(lead.phone);
          const lt = localTimeFor(lead.country);
          return (
            <li key={lead.id} className={'crm-call-row' + (overdue ? ' is-due' : '')}>
              <div className="crm-call-who">
                <b>{lead.name || 'Unnamed lead'}</b>
                <small>{[lead.country, lead.vehicle_interest || 'vehicle enquiry', lead.source].filter(Boolean).join(' · ')}</small>
                <small className="crm-call-meta">
                  <span className={'crm-call-chip st-' + (lead.status || 'new')}>{lead.status || 'new'}</span>
                  {lt && <span className={lt.part === 'night' ? 'crm-call-due' : ''} title={`Approximate local time in ${lead.country} (standard time, DST not applied)`}>
                    <Clock3 size={12} /> ≈{lt.time}{lt.part === 'night' ? ' — likely asleep' : lt.part === 'edge' ? ' — early/late' : ' local'}
                  </span>}
                  {lead.next_follow_up && <span className={overdue ? 'crm-call-due' : ''}><CalendarClock size={12} /> {overdue ? 'due ' : 'next '} {lead.next_follow_up}</span>}
                  {lead.budget ? <span>budget ${Number(lead.budget).toLocaleString('en-US')}</span> : null}
                  {logged[lead.id] && <span className="crm-call-logged"><Check size={12} /> {logged[lead.id]}</span>}
                </small>
              </div>
              <div className="crm-call-actions">
                <select className="crm-call-template" aria-label="Message template" value={templateFor[lead.id] || 'intro'}
                  onChange={e => setTemplateFor(v => ({ ...v, [lead.id]: e.target.value }))}
                  title="Which message WhatsApp and SMS pre-fill for this lead">
                  {CALL_TEMPLATES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
                <select className="crm-call-template crm-call-lang" aria-label="Message language" value={langFor[lead.id] || templateLangFor(lead)}
                  onChange={e => setLangFor(v => ({ ...v, [lead.id]: e.target.value }))}
                  title="Language the WhatsApp and SMS message is written in — picked from the lead's country, switchable per lead">
                  {TEMPLATE_LANGS.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
                <a className="crm-call-act is-call" href={dialHref(lead.phone)}><PhoneCall size={14} /> Call</a>
                {wa && <a className="crm-call-act is-wa" href={'https://wa.me/' + wa + '?text=' + encodeURIComponent(waText(lead))} target="_blank" rel="noreferrer"><MessageCircle size={14} /> WhatsApp</a>}
                <a className="crm-call-act" href={'sms:' + String(lead.phone).replace(/[^+\d]/g, '') + '?&body=' + encodeURIComponent(waText(lead))}><Mail size={14} /> SMS</a>
                <button type="button" className="crm-call-act" onClick={() => startWebCall(lead)} title="Free browser-to-browser voice call — opens your side and copies the customer's invite link"><Headphones size={14} /> Web call</button>
                <button type="button" className="crm-call-act is-ai" onClick={() => openAssist(lead)}><Sparkles size={14} /> AI script</button>
                <button type="button" className="crm-call-act" onClick={() => setTimelineFor(lead)}><Clock3 size={14} /> Timeline</button>
                <button type="button" className="crm-call-act" onClick={() => { setLogFor(logFor === lead.id ? null : lead.id); setCallbackDate(''); }}><ClipboardCopy size={14} /> Log outcome</button>
              </div>
              {logFor === lead.id && (
                <div className="crm-call-log">
                  {CALL_OUTCOMES.map(outcome => (
                    <button key={outcome.id} type="button" title={outcome.hint} onClick={() => logOutcome(lead, outcome)}>
                      <outcome.icon size={13} /> {outcome.label}
                    </button>
                  ))}
                  <label>Callback date <input type="date" value={callbackDate} min={today} onChange={e => setCallbackDate(e.target.value)} /></label>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {assist && <AiAssistModal assist={assist} onClose={() => setAssist(null)} />}
      {timelineFor && <LeadTimelineModal lead={timelineFor} activities={activities} onClose={() => setTimelineFor(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
//  WhatsApp desk — the business WhatsApp inbox inside the CRM.
//
//  Backed by /api/crm?entity=wa (api/_wa.js). Until the owner connects a Meta
//  Cloud API number (WHATSAPP_TOKEN / WHATSAPP_PHONE_ID / WHATSAPP_VERIFY_TOKEN
//  in Vercel — see WHATSAPP-DESK.md) the desk shows the honest setup path
//  instead of a dead UI. Replies are free inside Meta's 24-hour service
//  window; the desk never sends paid template messages.
// ---------------------------------------------------------------------------
export function WaDeskView({ token, canWrite, canToggleAuto, notify, stock = [], machinery = [] }) {
  const [state, setState] = useState({ loading: true, configured: false, conversations: [] });
  const [active, setActive] = useState(null);           // wa_id of the open thread
  const [thread, setThread] = useState({ loading: false, messages: [] });
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [auto, setAuto] = useState(null);               // 'on' | 'off' | null (unknown)
  const [newTo, setNewTo] = useState('');
  // Connection wizard (2026-11-13): the setup path lives IN the desk, not
  // only in WHATSAPP-DESK.md. The verify token the owner invents is typed
  // here so the webhook URL below is copy-ready with it filled in.
  const [vtok, setVtok] = useState('');
  const [checking, setChecking] = useState(false);
  // Direct connect (2026-11-11): paste the Meta credentials into the desk —
  // the API validates them with Meta's Graph BEFORE saving to the database,
  // so nothing broken can ever be stored. settings.write (admin) only.
  const [cTok, setCTok] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [connecting, setConnecting] = useState(false);
  const connectNow = async () => {
    if (!cTok.trim() || !cPhone.trim() || vtok.trim().length < 6) { notify('Fill all three fields: access token, phone-number ID, and a verify token of at least 6 characters.'); return; }
    setConnecting(true);
    try {
      const r = await call('/api/crm?entity=wa', token, { method: 'POST', body: JSON.stringify({ connect: { token: cTok.trim(), phone_id: cPhone.trim(), verify_token: vtok.trim() } }) });
      if (r.ok) {
        notify(`Connected! Meta confirms ${r.name ? r.name + ' — ' : ''}${r.number || 'your business number'} is live. One step left for INCOMING messages: register the webhook URL (step 4) in Meta with the same verify token.`);
        setCTok('');
        await load();
      } else notify(r.error || 'Meta refused the credentials — nothing was saved.');
    } catch (e) { notify(e.message); }
    finally { setConnecting(false); }
  };
  const disconnectNow = async () => {
    try {
      await call('/api/crm?entity=wa', token, { method: 'POST', body: JSON.stringify({ disconnect: 1 }) });
      notify('Desk credentials removed. If the three WHATSAPP_* variables are set in Vercel, they take over again.');
      await load();
    } catch (e) { notify(e.message); }
  };
  const webhookUrl = (typeof location !== 'undefined' ? location.origin : 'https://ar7traders.com')
    + '/api/leads?wa=webhook&key=' + (vtok.trim() ? encodeURIComponent(vtok.trim()) : 'YOUR_VERIFY_TOKEN');
  const copyText = async (what, text) => {
    try { await navigator.clipboard.writeText(text); notify(what + ' copied to the clipboard.'); }
    catch { notify('Could not copy — select and copy it by hand: ' + text); }
  };
  // Live test (2026-11): POST {test:1} asks Meta's Graph API about the
  // configured phone-number ID and reports the REAL connected number (or
  // Meta's exact error). Members without leads.write fall back to the
  // configured flag, which any signed-in member may read.
  const checkConnection = async () => {
    setChecking(true);
    try {
      const r = await call('/api/crm?entity=wa', token, { method: 'POST', body: JSON.stringify({ test: 1 }) });
      if (r.ok) {
        notify(`Connected! Meta confirms ${r.name ? r.name + ' — ' : ''}${r.number || 'your business number'} is live${r.quality ? ' (quality rating: ' + String(r.quality).toLowerCase() + ')' : ''}. Incoming messages will appear here.`);
        try { setState({ loading: false, ...(await call('/api/crm?entity=wa', token)) }); } catch { /* list refresh is cosmetic */ }
      } else {
        notify(r.error || 'Not connected yet — the three WHATSAPP_* variables are still missing in Vercel (step 3), or the project has not been redeployed since you added them.');
      }
    } catch {
      try {
        const r = await call('/api/crm?entity=wa', token);
        setState({ loading: false, ...r });
        notify(r.configured
          ? 'Configured — the three variables are set. Ask a member with the "Add / edit leads" permission to run the live Meta test.'
          : 'Not connected yet — the three WHATSAPP_* variables are still missing in Vercel (step 3), or the project has not been redeployed since you added them.');
      } catch (e2) { notify(e2.message); }
    }
    finally { setChecking(false); }
  };

  const load = async () => {
    if (!token) { setState({ loading: false, demo: true, configured: false, conversations: [] }); return; }
    try { setState({ loading: false, ...(await call('/api/crm?entity=wa', token)) }); }
    catch (e) { setState({ loading: false, configured: false, conversations: [], error: e.message }); }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!token) return;
    call('/api/settings', token).then(s => setAuto(s?.wa_auto_reply === 'on' ? 'on' : 'off')).catch(() => { });
  }, [token]);

  const openThread = async waId => {
    setActive(waId); setDraft('');
    setThread({ loading: true, messages: [] });
    try {
      const r = await call('/api/crm?entity=wa&with=' + encodeURIComponent(waId), token);
      setThread({ loading: false, messages: r.messages || [] });
    } catch (e) { setThread({ loading: false, messages: [], error: e.message }); }
  };

  // Stock picker (2026-11-26): a staff member answering "what have you got in
  // that budget?" used to open the website in another tab, copy a URL and paste
  // it. The desk now picks the listing from the same published stock the site
  // shows and inserts the public share text + link, which WhatsApp renders as
  // the listing's 1200×630 card (api/_wa.js sends with preview_url: true).
  // Both catalogues: cars (/inventory/<ref>) and machines
  // (/machinery/<type>/<ref>, "indicative FOB", card /api/og/m/<ref>).
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const origin = typeof location !== 'undefined' ? location.origin : 'https://ar7traders.com';
  const closePicker = () => { setPickerOpen(false); setPickerQuery(''); };
  const attachStock = car => { setDraft(d => appendStockLink(d, car, origin)); closePicker(); };
  // A machine's price label is the one the share card prints (US$62,500): the
  // message and the card a customer sees must agree word for word, and a
  // machine with no price gets no number at all.
  const machinePrice = m => machineUsdLabel(m);
  // "2019 Doosan DX300LC-9C", never "2019 Doosan Doosan DX300LC-9C": the
  // machine's name already contains its brand.
  const machineTitle = m => {
    const name = String(m?.name || '').trim() || [m?.brand, m?.model].filter(Boolean).join(' ');
    return [m?.year, name].filter(v => v !== null && v !== undefined && String(v).trim() !== '').join(' ');
  };
  const attachMachine = m => { setDraft(d => appendMachineLink(d, m, machinePrice(m), origin)); closePicker(); };
  const stockMatches = matchStock(stock, pickerQuery);
  const machineMatches = matchMachines(machinery, pickerQuery);
  const stockHits = stockMatches.length + machineMatches.length;

  const sendReply = async () => {
    const body = draft.trim();
    if (!body || !active) return;
    if (!canWrite) { notify('Your role cannot send messages — ask for the "Add / edit leads" permission.'); return; }
    setBusy(true);
    try {
      await call('/api/crm?entity=wa', token, { method: 'POST', body: JSON.stringify({ to: active, body }) });
      setDraft('');
      await openThread(active);
    } catch (e) { notify(e.message); }
    finally { setBusy(false); }
  };

  const aiDraft = async () => {
    if (!active) return;
    setDrafting(true);
    try {
      const r = await call('/api/crm?entity=wa', token, { method: 'POST', body: JSON.stringify({ ai: 'draft', wa_id: active }) });
      setDraft(r.text || '');
      notify(r.source === 'ai' ? 'AI draft ready — review it, edit it, then press Send.' : 'Draft ready (rule-based — connect GEMINI_API_KEY for smarter drafts).');
    } catch (e) { notify(e.message); }
    finally { setDrafting(false); }
  };

  const toggleAuto = async () => {
    const next = auto === 'on' ? 'off' : 'on';
    try {
      await call('/api/settings', token, { method: 'PATCH', body: JSON.stringify({ wa_auto_reply: next }) });
      setAuto(next);
      notify(next === 'on'
        ? 'AI auto-reply is ON — the agent answers new WhatsApp messages itself. Watch the thread and switch it off any time.'
        : 'AI auto-reply is OFF — the AI only drafts; a person presses Send.');
    } catch (e) { notify(e.message); }
  };

  const fmtWhen = iso => { try { return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };

  return (
    <div className="crm-call-desk crm-wa-desk">
      <div className="crm-call-explain">
        <p><b><MessageCircle size={14} /> Your business WhatsApp, inside the CRM.</b> Customers message your WhatsApp Business number; the conversation lands here for any team member to answer — with an <b>AI draft</b> one click away. <b>New numbers become leads automatically</b>: the first inbound message from an unknown number files a lead with the name and phone, so no enquiry is ever lost. Replies inside Meta's 24-hour service window are <b>free</b>. Calls stay free too: use the customer's wa.me link on the Call desk, or send them a <i>Web call</i> link.</p>
        {state.configured && !state.loading && (
          <p className="crm-hint"><b style={{ color: 'var(--crm-green, #2f9e68)' }}>● Connected</b> — WhatsApp Business number ID {state.number_id || '…'} is live{state.source === 'desk' ? ' (credentials saved from this desk)' : ' (via Vercel environment variables)'}. Messages customers send to it appear below. <button type="button" className="crm-call-act is-wa" onClick={checkConnection} disabled={checking}><RefreshCw size={13} /> {checking ? 'Testing…' : 'Test connection'}</button> asks Meta which number is actually connected.{canToggleAuto && state.source === 'desk' && <> <button type="button" className="crm-call-act" onClick={disconnectNow}><X size={13} /> Disconnect</button></>}</p>
        )}
        {state.demo && <p className="crm-hint">Demo mode — sign in to the live CRM to use the WhatsApp desk.</p>}
        {canToggleAuto && state.configured && (
          <p className="crm-hint">
            <button type="button" className="crm-call-act is-ai" onClick={toggleAuto}>
              <Bot size={14} /> AI auto-reply: {auto === 'on' ? 'ON' : 'OFF'}
            </button>
            &nbsp;Off = AI drafts, a person sends (recommended). On = the AI answers new messages by itself and signs as “AI agent”.
          </p>
        )}
      </div>

      {!state.configured && !state.loading && !state.demo && (
        <div className="crm-call-log" style={{ display: 'block' }}>
          <p style={{ margin: '0 0 8px' }}><b><MessageCircle size={14} /> Connect your WhatsApp Business number — 5 steps, ~20 minutes, free.</b> You do this once; after that every customer message lands on this desk.</p>
          <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 8, fontSize: '.9rem' }}>
            <li><b>Log in at Meta for Developers first.</b> Open <a href="https://developers.facebook.com/" target="_blank" rel="noreferrer">developers.facebook.com <ExternalLink size={10} /></a>, log in with the Facebook account that manages your business and accept the developer terms (first time only). Then open <a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer">My Apps <ExternalLink size={10} /></a> → Create app → type <i>Business</i> → add the <b>WhatsApp</b> product. <i>Heads-up:</i> opening My Apps while logged out shows Meta&rsquo;s &ldquo;the link you followed may be broken&rdquo; page — that is their login wall, not a dead link; log in and it loads. Meta gives you a free test number immediately; you can attach your real business number later in the same screen.</li>
            <li><b>Copy two values</b> from WhatsApp → API Setup: the <b>access token</b> (generate a permanent one via a System User in Business Settings) and the <b>Phone number ID</b> (the long ID under the number — not the phone number itself).</li>
            <li><b>Add three variables in Vercel</b> (Project → Settings → Environment Variables), then redeploy:
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                {['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID', 'WHATSAPP_VERIFY_TOKEN'].map(k => (
                  <button key={k} type="button" className="crm-call-act" onClick={() => copyText(k, k)} title="Copy the variable name"><ClipboardCopy size={12} /> <code>{k}</code></button>
                ))}
              </div>
              <small style={{ opacity: .75 }}>WHATSAPP_VERIFY_TOKEN is any secret word you invent — type it here to build your webhook URL:</small>
              <input value={vtok} onChange={e => setVtok(e.target.value)} placeholder="your-secret-verify-token" aria-label="Verify token" style={{ display: 'block', marginTop: 4, width: 'min(320px,100%)' }} />
            </li>
            <li><b>Register the webhook</b> in Meta → WhatsApp → Configuration: Callback URL = the address below, Verify token = the same secret, then subscribe to the <b>messages</b> field.
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
                <code style={{ fontSize: '.78rem', wordBreak: 'break-all' }}>{webhookUrl}</code>
                <button type="button" className="crm-call-act" onClick={() => copyText('Webhook URL', webhookUrl)}><ClipboardCopy size={12} /> Copy URL</button>
              </div>
            </li>
            <li><b>Confirm:</b> <button type="button" className="crm-call-act is-wa" onClick={checkConnection} disabled={checking}><RefreshCw size={13} /> {checking ? 'Testing…' : 'Test connection'}</button> — it asks Meta directly and reports the connected number, or the exact error (wrong token, wrong phone-number ID…) so you know which step to fix.</li>
          </ol>
          {canToggleAuto && (
            <div style={{ marginTop: 14, padding: '12px 14px', border: '1px dashed var(--crm-gold, #b98a2f)', borderRadius: 10 }}>
              <p style={{ margin: '0 0 8px' }}><b><KeyRound size={14} /> Or connect directly — paste the two values here.</b> No Vercel, no environment variables, no redeploy: the desk asks Meta to confirm the credentials and saves them server-side only if Meta accepts. They are never shown again, and only an admin can do this.</p>
              <div style={{ display: 'grid', gap: 6, maxWidth: 440 }}>
                <input value={cTok} onChange={e => setCTok(e.target.value)} type="password" placeholder="Access token (EAAG…, from WhatsApp → API Setup)" aria-label="WhatsApp access token" autoComplete="off" />
                <input value={cPhone} onChange={e => setCPhone(e.target.value)} placeholder="Phone number ID (the long digits ID, not the phone number)" aria-label="WhatsApp phone-number ID" />
                <input value={vtok} onChange={e => setVtok(e.target.value)} placeholder="Verify token — any secret word, 6+ characters" aria-label="Verify token for direct connect" />
                <button type="button" className="crm-call-act is-wa" onClick={connectNow} disabled={connecting} style={{ justifyContent: 'center' }}><KeyRound size={13} /> {connecting ? 'Checking with Meta…' : 'Connect now'}</button>
              </div>
              <small style={{ opacity: .75, display: 'block', marginTop: 6 }}>Replies work the moment Meta accepts. Receiving messages still needs step 4 above — register the webhook URL (it uses the same verify token) once in Meta.</small>
            </div>
          )}
          <p className="crm-hint" style={{ marginTop: 8 }}>Honest cost note: receiving messages and replying within Meta’s 24-hour service window is <b>free</b>; starting a conversation first (template messages) is billed by Meta per message, so this desk never sends those. Full guide with screenshots: <b>WHATSAPP-DESK.md</b> in the repository.</p>
        </div>
      )}

      {/* Layout lives in crm.css (.crm-wa-grid): on a phone the thread needs
          the full width, so the two-column desk stacks. */}
      <div className={'crm-wa-grid' + (active ? ' is-thread' : '')}>
        <div className="crm-wa-list">
          <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
            <input value={newTo} onChange={e => setNewTo(e.target.value)} placeholder="+2547… start a chat" aria-label="WhatsApp number to open"
              style={{ flex: 1 }} />
            <button type="button" className="crm-call-act" onClick={() => { const d = newTo.replace(/\D/g, ''); if (d.length >= 7) { openThread(d); setNewTo(''); } else notify('Enter the full international number, e.g. +254 711 223344'); }}>Open</button>
          </div>
          {state.loading && <p className="crm-hint">Loading conversations…</p>}
          {state.error && <p className="crm-hint">{state.error}</p>}
          {!state.loading && !(state.conversations || []).length && <p className="crm-hint">No conversations yet. When a customer messages your WhatsApp number, the thread appears here.</p>}
          <ul className="crm-wa-convos">
            {(state.conversations || []).map(c => (
              <li key={c.wa_id}>
                <button type="button" onClick={() => openThread(c.wa_id)}
                  className={'crm-call-act' + (active === c.wa_id ? ' is-wa' : '')}
                  style={{ width: '100%', justifyContent: 'flex-start', textAlign: 'left', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                  <b>{c.name || '+' + c.wa_id}</b>
                  <small style={{ opacity: .75 }}>{c.last_dir === 'out' ? 'You: ' : ''}{String(c.last || '').slice(0, 48)}{String(c.last || '').length > 48 ? '…' : ''}</small>
                  <small style={{ opacity: .55 }}>{fmtWhen(c.last_at)} · {c.count} msg</small>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="crm-wa-thread">
          {!active && <div className="crm-empty"><MessageCircle /><h3>Pick a conversation</h3><p>Open a thread on the left, or start one with a customer's number. Remember: free-form replies reach customers who wrote to you in the last 24 hours; otherwise WhatsApp requires a paid template message.</p></div>}
          {active && (<>
            <div className="crm-wa-thread-head">
              <b>+{active}</b>
              <a className="crm-call-act is-wa" href={'https://wa.me/' + active} target="_blank" rel="noreferrer"><PhoneCall size={13} /> Voice call (your phone)</a>
              <button type="button" className="crm-call-act" onClick={() => openThread(active)}><RefreshCw size={13} /> Refresh</button>
            </div>
            <div className="crm-wa-msgs">
              {thread.loading && <p className="crm-hint">Loading messages…</p>}
              {thread.error && <p className="crm-hint">{thread.error}</p>}
              {!thread.loading && !thread.messages.length && <p className="crm-hint">No stored messages with this number yet — your first message below starts the thread (24-hour rule applies).</p>}
              {thread.messages.map(m => (
                <div key={m.id} style={{
                  alignSelf: m.direction === 'out' ? 'flex-end' : 'flex-start', maxWidth: '78%',
                  background: m.direction === 'out' ? 'rgba(47,158,104,.18)' : 'rgba(128,128,128,.14)',
                  border: '1px solid rgba(128,128,128,.18)', borderRadius: 10, padding: '7px 11px'
                }}>
                  <div style={{ whiteSpace: 'pre-wrap', fontSize: '.92rem' }}>{m.body}</div>
                  <small style={{ opacity: .6 }}>{m.direction === 'out' ? (m.actor || 'Staff') + ' · ' : ''}{fmtWhen(m.created_at)}{m.status ? ' · ' + m.status : ''}</small>
                </div>
              ))}
            </div>
            {pickerOpen && (
              <div className="crm-wa-stock" role="group" aria-label="Attach a listing link to this reply">
                <input value={pickerQuery} onChange={e => setPickerQuery(e.target.value)} autoFocus
                  placeholder="Search cars and machines by make, model or reference…" aria-label="Search stock"
                  onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); closePicker(); } }} />
                {stockMatches.length > 0 && (
                  <>
                    <b className="crm-wa-stock-head">Cars</b>
                    <ul>
                      {stockMatches.map(c => (
                        <li key={'car-' + c.id}>
                          <button type="button" onClick={() => attachStock(c)}>
                            <b>{[c.year, c.make, c.model].filter(Boolean).join(' ')}</b>
                            <small>{stockRefOf(c)}{c.price ? ' · ' + c.price : ''}</small>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {machineMatches.length > 0 && (
                  <>
                    <b className="crm-wa-stock-head">Machinery</b>
                    <ul>
                      {machineMatches.map(m => (
                        <li key={'mch-' + machineRefOf(m)}>
                          <button type="button" onClick={() => attachMachine(m)}>
                            <b>{machineTitle(m)}</b>
                            <small>
                              {machineRefOf(m)}{m.type ? ' · ' + m.type : ''}
                              {machinePrice(m) ? ' · ' + machinePrice(m) + ' indicative FOB' : ''}
                              {m.status && m.status !== 'Available' ? ' · ' + m.status : ''}
                            </small>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {!stockHits && (pickerQuery.trim()
                  ? <small className="crm-hint">No published car or machine matches that. The link is only ever to a live listing — a customer who clicks a sold car gets an apology, not a car.</small>
                  : <small className="crm-hint">No published stock to link yet. A listing appears here the moment it is published on the website — drafts and removed rows never do.</small>)}
                <small className="crm-hint">Adds the listing's own text and link to your reply. WhatsApp shows its card beside the message; nothing about the price is stated beyond what the listing publishes.</small>
              </div>
            )}
            <div className="crm-wa-compose">
              <textarea value={draft} onChange={e => setDraft(e.target.value)} rows={2} placeholder="Write a reply…" aria-label="WhatsApp reply" />
              <button type="button" className="crm-call-act" onClick={() => { setPickerOpen(o => !o); setPickerQuery(''); }}
                aria-expanded={pickerOpen} title="Attach a car or machine from the live stock list — the reply carries its link and WhatsApp draws the card">
                <CarFront size={14} /> Stock link
              </button>
              <button type="button" className="crm-call-act is-ai" onClick={aiDraft} disabled={drafting} title="AI writes a draft from the conversation and live stock — you review and send">
                <Sparkles size={14} /> {drafting ? 'Drafting…' : 'AI draft'}
              </button>
              <button type="button" className="crm-call-act is-wa" onClick={sendReply} disabled={busy || !draft.trim()}>
                <Send size={14} /> {busy ? 'Sending…' : 'Send'}
              </button>
            </div>
          </>)}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
//  Prospect radar — public business contacts of used-car importers, collected
//  by scripts/prospect-scan.mjs (weekly GitHub Action) or added by hand, then
//  reviewed by a person and converted into Leads. Nothing is auto-emailed.
// ---------------------------------------------------------------------------
function ProspectsView({ rows, canWrite, canLead, notify, quickPatch, onAdd, onConvert, onScan }) {
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ company: '', website: '', country: '', email: '', phone: '' });
  const [busyId, setBusyId] = useState(null);
  // AI scout (2026-11-13): paste a public directory URL, the server reads the
  // page and files each listed business's PUBLISHED contacts as prospects —
  // the weekly scanner's job, on demand, without opening GitHub.
  const [scanUrl, setScanUrl] = useState('');
  const [scanCountry, setScanCountry] = useState('');
  const [scanning, setScanning] = useState(false);
  const STATUSES = ['new', 'contacted', 'qualified', 'converted', 'ignored'];

  const runScan = async e => {
    e.preventDefault();
    if (!onScan) { notify('The AI scout needs the live CRM — it is disabled in offline/demo mode.'); return; }
    if (!canWrite) { notify('Your role cannot add prospects — ask for the "Add / edit leads" permission.'); return; }
    const u = scanUrl.trim(); if (!u) return;
    setScanning(true);
    try {
      const r = await onScan(u, scanCountry.trim());
      notify(r.inserted
        ? `AI scout filed ${r.inserted} new prospect${r.inserted === 1 ? '' : 's'} from that page (${r.skipped} already known).${r.note ? ' ' + r.note : ''}`
        : `AI scout found no new published contacts on that page${r.skipped ? ` (${r.skipped} already in your list)` : ''}.${r.note ? ' ' + r.note : ''}`);
      if (r.inserted) setScanUrl('');
    } catch (err) { notify(err.message); }
    finally { setScanning(false); }
  };

  const submitAdd = async e => {
    e.preventDefault();
    if (!form.company.trim()) { notify('Company name is required'); return; }
    try {
      await onAdd({
        company: form.company.trim(), website: form.website.trim() || null, country: form.country.trim() || null,
        emails: form.email.trim() ? [form.email.trim().toLowerCase()] : [], phones: form.phone.trim() ? [form.phone.trim()] : [],
        source_url: null, status: 'new'
      });
      setForm({ company: '', website: '', country: '', email: '', phone: '' }); setAdding(false);
    } catch { /* save() already notified */ }
  };

  const convert = async p => {
    if (!canLead) { notify('Your role cannot create leads.'); return; }
    setBusyId(p.id);
    try { await onConvert(p); } catch (e) { notify(e.message); }
    finally { setBusyId(null); }
  };

  return (
    <div className="crm-call-desk crm-prospects">
      <div className="crm-call-explain">
        <p><b><Radar size={14} /> Fuel for outreach.</b> Point the <b>AI scout</b> below at any public directory page (trade associations, importer directories, “find a dealer” pages) and it files each listed company's <b>published business contacts</b> here — the weekly GitHub scanner does the same automatically for the pages in <code>scripts/prospect-sources.txt</code>. A person reviews, then <b>Convert to lead</b> moves them into the pipeline and the Call desk. Nothing is ever emailed automatically — that is how sender domains get blacklisted.</p>
        <p className="crm-hint">The scout cannot invent contacts: every email and phone it saves must be printed on the page it read, robots.txt is respected, and the source link is kept on each prospect. Public business contact details only; respect every unsubscribe/removal request.</p>
      </div>
      <form className="crm-call-log" onSubmit={runScan} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <b style={{ fontSize: '.82rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}><Sparkles size={14} /> AI scout</b>
        <input value={scanUrl} onChange={e => setScanUrl(e.target.value)} placeholder="https://… a public page that lists importers/dealers" aria-label="Directory page URL to scan" style={{ flex: '1 1 300px', minWidth: 200 }} />
        <input value={scanCountry} onChange={e => setScanCountry(e.target.value)} placeholder="Country (optional)" aria-label="Country these businesses are in" style={{ width: 150 }} />
        <button type="submit" className="crm-call-act is-ai" disabled={scanning || !scanUrl.trim()}>
          <Radar size={14} /> {scanning ? 'Scanning…' : 'Scan page'}
        </button>
        {scanning && <small style={{ opacity: .7 }}>Reading the page and extracting published contacts — up to ~30 seconds…</small>}
      </form>
      <div className="crm-call-stats" role="status">
        <span><b>{rows.length}</b> prospects</span>
        <span><b>{rows.filter(p => (p.status || 'new') === 'new').length}</b> waiting for review</span>
        <span><b>{rows.filter(p => p.status === 'converted').length}</b> converted to leads</span>
        {canWrite && <button type="button" className="crm-call-act" onClick={() => setAdding(a => !a)}><Plus size={14} /> Add by hand</button>}
      </div>
      {adding && (
        <form className="crm-call-log" onSubmit={submitAdd} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <input required placeholder="Company *" value={form.company} onChange={e => setForm(f => ({ ...f, company: e.target.value }))} aria-label="Company" />
          <input placeholder="Website" value={form.website} onChange={e => setForm(f => ({ ...f, website: e.target.value }))} aria-label="Website" />
          <input placeholder="Country" value={form.country} onChange={e => setForm(f => ({ ...f, country: e.target.value }))} aria-label="Country" />
          <input placeholder="Email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} aria-label="Email" type="email" />
          <input placeholder="Phone" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} aria-label="Phone" />
          <button type="submit" className="crm-call-act is-wa"><Save size={14} /> Save prospect</button>
        </form>
      )}
      {rows.length === 0 && (
        <div className="crm-empty"><Radar /><h3>No prospects yet</h3><p>Paste a public directory page into the <b>AI scout</b> above and press Scan — it files every published business contact it finds. Or add companies by hand. The weekly radar only scans source pages you have chosen: add directory URLs to <b>scripts/prospect-sources.txt</b> (or the <b>PROSPECT_SOURCES</b> repository variable on GitHub) — until you do, it has nothing to scan and will file nothing.</p></div>
      )}
      <ul className="crm-call-list">
        {rows.map(p => {
          const wa = String((p.phones || [])[0] || '').replace(/\D/g, '');
          return (
            <li key={p.id} className="crm-call-row">
              <div className="crm-call-who">
                <b>{p.company || 'Unknown company'}</b>
                <small>
                  {[p.country, p.website ? p.website.replace(/^https?:\/\//, '') : null].filter(Boolean).join(' · ')}
                  {p.source_url ? <> · <a href={p.source_url} target="_blank" rel="noreferrer">source <ExternalLink size={10} /></a></> : null}
                </small>
                <small className="crm-call-meta">
                  <span className={'crm-call-chip st-' + (p.status || 'new')}>{p.status || 'new'}</span>
                  {(p.emails || []).map(e => <a key={e} href={'mailto:' + e}>{e}</a>)}
                  {(p.phones || []).map(ph => <span key={ph}>{ph}</span>)}
                  {p.note ? <span>{p.note}</span> : null}
                </small>
              </div>
              <div className="crm-call-actions">
                {p.website && <a className="crm-call-act" href={p.website} target="_blank" rel="noreferrer"><Globe size={14} /> Website</a>}
                {(p.emails || [])[0] && <a className="crm-call-act" href={'mailto:' + p.emails[0]}><Mail size={14} /> Email</a>}
                {wa && <a className="crm-call-act is-wa" href={'https://wa.me/' + wa} target="_blank" rel="noreferrer"><MessageCircle size={14} /> WhatsApp</a>}
                {canWrite && (
                  <select className="crm-call-template" aria-label="Prospect status" value={p.status || 'new'}
                    onChange={e => quickPatch(p, { status: e.target.value })}>
                    {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                )}
                {p.status !== 'converted' && (
                  <button type="button" className="crm-call-act is-ai" disabled={busyId === p.id} onClick={() => convert(p)}>
                    <Users size={14} /> {busyId === p.id ? 'Converting…' : 'Convert to lead'}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// AI assist modal for one lead: readiness score with its evidence, matching
// published stock, and outreach drafts to COPY — there is no send button on
// purpose. The server note explains honestly whether Gemini or the
// deterministic rules wrote the drafts.
function AiAssistModal({ assist, onClose }) {
  const { lead, loading, data, error } = assist;
  const [copied, setCopied] = useState(null);
  const copy = async (what, text) => {
    try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(null), 1600); } catch {}
  };
  const waHref = data && lead.phone
    ? 'https://wa.me/' + String(lead.phone).replace(/\D/g, '') + '?text=' + encodeURIComponent(data.drafts.whatsapp)
    : null;
  const mailHref = data && lead.email
    ? 'mailto:' + lead.email + '?subject=' + encodeURIComponent(data.drafts.email_subject) + '&body=' + encodeURIComponent(data.drafts.email_body)
    : null;
  return (
    <div className="crm-modal-bg" onMouseDown={onClose}>
      <div className="crm-ai-modal" onMouseDown={e => e.stopPropagation()}>
        <header>
          <div>
            <small><Sparkles size={13} /> AI ASSIST · DRAFTS ONLY — NOTHING IS SENT</small>
            <h2>{lead.name || 'Lead'}</h2>
          </div>
          {data && <em className={'crm-ai-provider ' + data.provider}>{data.provider === 'gemini' ? 'Gemini draft' : 'Rule-based draft'}</em>}
          <button onClick={onClose} type="button" aria-label="Close"><X /></button>
        </header>
        {loading && <div className="crm-ai-busy"><RefreshCw className="spin" /> Scoring the lead and drafting outreach…</div>}
        {error && <div className="crm-ai-error"><ShieldAlert /> {error}</div>}
        {data && <div className="crm-ai-body">
          <section className="crm-ai-score">
            <div className="crm-ai-score-num"><b>{data.score.score}</b><span>/10</span><small>follow-up priority</small></div>
            <ul>
              {(data.score.evidence || []).map((e, i) => <li key={i} className="plus">+{e.points} {e.reason}</li>)}
              {(data.score.missing || []).slice(0, 3).map((m, i) => <li key={'m' + i} className="miss">missing: {m}</li>)}
            </ul>
          </section>
          {data.sanitised?.flags?.length > 0 && <p className="crm-ai-flag"><ShieldAlert size={13} /> Instruction-like text was removed from the customer message before drafting.</p>}
          <section>
            <h3>Matching published stock</h3>
            {data.cars.matches.length === 0 && data.machines.matches.length === 0
              ? <p className="crm-ai-note">{data.cars.note}</p>
              : <ul className="crm-ai-stock">
                  {data.cars.matches.map(m => <li key={m.stock_no || m.name}><a href={m.href} target="_blank" rel="noreferrer">{m.name} <ExternalLink size={11} /></a><span>{m.priceUsd ? 'USD ' + Math.round(m.priceUsd).toLocaleString('en-US') + ' FOB (indicative)' : 'price on request'}{m.location ? ' · ' + m.location : ''}</span><small>{m.reason}</small></li>)}
                  {data.machines.matches.map(m => <li key={m.ref}><a href={m.href} target="_blank" rel="noreferrer">{m.name} <ExternalLink size={11} /></a><span>{m.priceUsd ? 'USD ' + Math.round(m.priceUsd).toLocaleString('en-US') + ' FOB (indicative)' : 'price on request'}</span><small>{m.reason}</small></li>)}
                </ul>}
          </section>
          <section>
            <div className="crm-ai-draft-head"><h3>E-mail draft</h3><div>{mailHref && <a className="crm-ai-act" href={mailHref}><Mail size={13} /> Open in e-mail</a>}<button className="crm-ai-act" onClick={() => copy('email', 'Subject: ' + data.drafts.email_subject + '\n\n' + data.drafts.email_body)} type="button"><Copy size={13} /> {copied === 'email' ? 'Copied!' : 'Copy'}</button></div></div>
            <p className="crm-ai-subject">{data.drafts.email_subject}</p>
            <pre>{data.drafts.email_body}</pre>
          </section>
          <section>
            <div className="crm-ai-draft-head"><h3>WhatsApp draft</h3><div>{waHref && <a className="crm-ai-act" href={waHref} target="_blank" rel="noreferrer"><MessageCircle size={13} /> Open in WhatsApp</a>}<button className="crm-ai-act" onClick={() => copy('wa', data.drafts.whatsapp)} type="button"><Copy size={13} /> {copied === 'wa' ? 'Copied!' : 'Copy'}</button></div></div>
            <pre>{data.drafts.whatsapp}</pre>
          </section>
          {data.drafts.call_script && <section>
            <div className="crm-ai-draft-head"><h3>Phone call script</h3><div>{lead.phone && <a className="crm-ai-act" href={dialHref(lead.phone)}><Phone size={13} /> Call now</a>}<button className="crm-ai-act" onClick={() => copy('call', data.drafts.call_script)} type="button"><Copy size={13} /> {copied === 'call' ? 'Copied!' : 'Copy'}</button></div></div>
            <pre>{data.drafts.call_script}</pre>
          </section>}
          {data.note && <p className="crm-ai-note">{data.note}</p>}
          <p className="crm-ai-disclaimer">{data.disclaimer} {data.score.disclaimer}</p>
        </div>}
      </div>
    </div>
  );
}

export function EntityView({ entity, rows, onEdit, onDelete, onManagePhotos, onViewGallery, onQuickPatch, statusOptions, query, onClearSearch, defaultViewMode = 'table', onPublish, onUnpublish, onArchive, onAddToDesk, onAiAssist }) {
  const { fmt } = useCurrency();
  const [viewMode, setViewMode] = useState(defaultViewMode);
  const [chipFilter, setChipFilter] = useState('all');
  // 2026-11-08: bulk lead actions — ids ticked on the lead cards. A bar
  // appears while anything is selected: move every ticked lead to a stage
  // or schedule their next follow-up in one go (each change goes through
  // the same quickPatch/permission path as a single edit).
  const [bulkSel, setBulkSel] = useState([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  // Per-lead AI assist: { lead, loading, data, error }. The modal only shows
  // what the server returned — drafts for a person to copy, never a send.
  const [assist, setAssist] = useState(null);
  const runAssist = async lead => {
    setAssist({ lead, loading: true });
    try { setAssist({ lead, data: await onAiAssist(lead) }); }
    catch (e) { setAssist({ lead, error: e.message || 'AI assist failed' }); }
  };
  const [sort, setSort] = useState(null); // { key, dir: 'asc' | 'desc' }
  const leadFilter = chipFilter; // shared chip state, named for the leads branch below
  const isVehicleType = entity === 'vehicles' || entity === 'listings';

  // Reset the quick filters whenever the operator switches entity tab, so a
  // stale "sold" chip from Inventory never bleeds into Website cars.
  useEffect(() => {
    setChipFilter('all');
    setSort(null);
    setBulkSel([]); // 2026-11-08: a selection never survives a tab switch
  }, [entity]);

  // Status chips (vehicles + listings): one chip per status present in the
  // data — ordered by the configured status options, extras appended — plus a
  // "No photos" chip that surfaces records with an empty gallery.
  const chipStatuses = useMemo(() => {
    if (entity === 'machinery') return MACHINERY_REVIEW_CHIPS.map(c => c.id);
    if (!isVehicleType) return [];
    const present = [...new Set(rows.map(r => r.status).filter(Boolean))];
    const ordered = (statusOptions || []).filter(s => present.includes(s));
    const extras = present.filter(s => !ordered.includes(s));
    return [...ordered, ...extras];
  }, [isVehicleType, entity, rows, statusOptions]);
  const noPhotosCount = isVehicleType ? rows.filter(r => extractPhotos(r).length === 0).length : 0;

  // The machinery review queue: only show a chip when something actually needs
  // a person. A machine with photos, a price and a live source needs nothing,
  // and an empty chip would just be noise in the toolbar.
  const machineryChipCount = id => rows.filter(r => machineryNeedsReview(r).includes(id)).length;
  const chipCounts = id => id === 'all' ? rows.length
    : entity === 'machinery' ? machineryChipCount(id)
      : id === 'no_photos' ? noPhotosCount
        : rows.filter(r => r.status === id).length;
  const chipVisible = entity === 'machinery'
    ? (chipFilter === 'all' ? rows : rows.filter(r => machineryNeedsReview(r).includes(chipFilter)))
    : (!isVehicleType || chipFilter === 'all' ? rows : rows.filter(r =>
        chipFilter === 'no_photos' ? extractPhotos(r).length === 0 : r.status === chipFilter));

  // Sorting (vehicles + listings table view): click a header to sort ascending,
  // click again to flip direction. Nulls always sink to the bottom.
  const toggleSort = key => setSort(s => (s && s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
  const sortValue = (row, key) => {
    if (key === 'photos') return extractPhotos(row).length;
    return row[key];
  };
  // Machinery: enable header sorting (it is a table, and 'Added by' is worth
  // sorting by) without changing what the car tabs do.
  const canSort = isVehicleType || entity === 'machinery';
  const sortedRows = useMemo(() => {
    if (!(isVehicleType || entity === 'machinery') || viewMode !== 'table' || !sort) return chipVisible;
    const dir = sort.dir === 'desc' ? -1 : 1;
    return [...chipVisible].sort((a, b) => {
      const av = sortValue(a, sort.key);
      const bv = sortValue(b, sort.key);
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      return String(av).localeCompare(String(bv), undefined, { numeric: true }) * dir;
    });
  }, [chipVisible, sort, isVehicleType, viewMode]);

  const statusPicker = (row, current) => (
    <select
      className={'crm-status crm-status-select ' + statusClass(current)}
      value={current ?? ''}
      title="Change status"
      onClick={e => e.stopPropagation()}
      onChange={e => onQuickPatch(row, { status: e.target.value })}
    >
      {current && !(statusOptions || []).includes(current) && <option value={current}>{pretty(current)}</option>}
      {(statusOptions || []).map(o => <option key={o} value={o}>{pretty(o)}</option>)}
    </select>
  );

  if (!rows.length) {
    const searching = query && query.trim();
    return (
      <div className="crm-empty">
        <Search />
        <h3>{searching ? 'No records match your search' : 'No records yet'}</h3>
        <p>{searching
          ? <>Nothing found for “{query}”. Try a different keyword or clear the search.</>
          : <>Add your first record with the <b>Add</b> button above.</>}</p>
        {searching && onClearSearch && (
          <button className="crm-chip active" onClick={onClearSearch} type="button">Clear search</button>
        )}
      </div>
    );
  }

  if (entity === 'leads') {
    const isOpenLead = x => !['won', 'lost'].includes(x.status);
    const counts = {
      all: rows.length,
      overdue: rows.filter(x => isOpenLead(x) && isOverdue(x.next_follow_up)).length,
      new: rows.filter(x => x.status === 'new').length,
      open: rows.filter(x => ['qualified', 'proposal', 'negotiation'].includes(x.status)).length,
      won: rows.filter(x => x.status === 'won').length,
      lost: rows.filter(x => x.status === 'lost').length
    };
    const leadRows = leadFilter === 'all' ? rows : rows.filter(x =>
      leadFilter === 'overdue' ? isOpenLead(x) && isOverdue(x.next_follow_up)
        : leadFilter === 'open' ? ['qualified', 'proposal', 'negotiation'].includes(x.status)
          : x.status === leadFilter
    );
    // Follow-up control: "Done" marks it complete and clears the overdue
    // warning; the "Next" row schedules the following touch separately, so
    // the two actions can never be confused.
    const followDone = (x, next) => onQuickPatch(x, { next_follow_up: next });
    // 2026-11-08: bulk bar helpers. Applies the patch lead-by-lead through
    // onQuickPatch so permissions, offline mode and notices all behave
    // exactly as they do for a single-card edit.
    const pickedLeads = rows.filter(x => bulkSel.includes(x.id));
    const togglePick = x => setBulkSel(v => v.includes(x.id) ? v.filter(i => i !== x.id) : [...v, x.id]);
    const bulkApply = async patch => {
      if (bulkBusy || !onQuickPatch || !pickedLeads.length) return;
      setBulkBusy(true);
      try { for (const x of pickedLeads) await onQuickPatch(x, patch); }
      finally { setBulkBusy(false); setBulkSel([]); }
    };
    return (
      <div className="crm-lead-wrap">
        {onQuickPatch && bulkSel.length > 0 && (
          <div className="crm-bulk-bar" role="region" aria-label="Bulk lead actions">
            <b>{bulkSel.length} lead{bulkSel.length > 1 ? 's' : ''} selected</b>
            <label>Move to stage
              <select disabled={bulkBusy} value="" onChange={e => { if (e.target.value) bulkApply({ status: e.target.value }); }}>
                <option value="" disabled>Choose…</option>
                {(statusOptions || []).map(o => <option key={o} value={o}>{pretty(o)}</option>)}
              </select>
            </label>
            <span className="crm-bulk-follow">Follow-up
              <button disabled={bulkBusy} onClick={() => bulkApply({ next_follow_up: addDays(3) })} type="button">+3 days</button>
              <button disabled={bulkBusy} onClick={() => bulkApply({ next_follow_up: addDays(7) })} type="button">+1 week</button>
              <button disabled={bulkBusy} onClick={() => bulkApply({ next_follow_up: null })} type="button">Mark done</button>
            </span>
            <button className="crm-bulk-clear" disabled={bulkBusy} onClick={() => setBulkSel([])} type="button">Clear</button>
            {bulkBusy && <em>Updating…</em>}
          </div>
        )}
        <div className="crm-chips">
          {[['all', 'All'], ['overdue', 'Overdue'], ['new', 'New'], ['open', 'In progress'], ['won', 'Won'], ['lost', 'Lost']].map(([id, label]) => (
            <button key={id} className={'crm-chip ' + (leadFilter === id ? 'active' : '') + (id === 'overdue' && counts.overdue > 0 ? ' alert' : '')} onClick={() => setChipFilter(id)} type="button">
              {label} <em>{counts[id]}</em>
            </button>
          ))}
        </div>
        {!leadRows.length ? (
          <div className="crm-empty"><Search /><h3>No leads in this view</h3><p>Switch filters or add a new lead.</p></div>
        ) : (
          <div className="crm-lead-grid">
            {leadRows.map(x => (
              <article key={x.id} className={bulkSel.includes(x.id) ? 'is-picked' : ''}>
                <div>
                  <span>{(x.name || '?').slice(0, 2).toUpperCase()}</span>
                  {onQuickPatch && <input type="checkbox" className="crm-bulk-pick" title="Select for bulk actions" aria-label={'Select lead ' + (x.name || '')} checked={bulkSel.includes(x.id)} onChange={() => togglePick(x)} />}
                  {onQuickPatch && statusOptions ? statusPicker(x, x.status) : <em className={'crm-status ' + statusClass(x.status)}>{pretty(x.status)}</em>}
                </div>
                <h3>{x.name}</h3>
                <p>{x.vehicle_interest}</p>
                <dl>
                  <div><dt>Market</dt><dd>{x.country}</dd></div>
                  <div><dt>Budget</dt><dd>{fmt(x.budget)}</dd></div>
                  <div><dt>Owner</dt><dd>{x.assigned_to || '—'}</dd></div>
                </dl>
                {isOpenLead(x) && (
                  <div className={'crm-follow ' + (isOverdue(x.next_follow_up) ? 'is-overdue' : '')}>
                    <div className="crm-follow-head">
                      <span className="crm-follow-due">
                        <Clock3 size={12} />
                        {x.next_follow_up
                          ? (isOverdue(x.next_follow_up) ? 'Overdue since ' + date(x.next_follow_up) : 'Next follow-up ' + date(x.next_follow_up))
                          : 'No follow-up scheduled'}
                      </span>
                      <button className="crm-follow-done" title="Mark this follow-up done and clear the warning" onClick={() => followDone(x, null)} type="button">
                        <Check size={13} /> Done
                      </button>
                    </div>
                    <div className="crm-follow-next" title="Schedule the next follow-up from today">
                      <span>Schedule next</span>
                      <div className="crm-follow-next-opts">
                        <button onClick={() => followDone(x, addDays(3))} type="button">+3 days</button>
                        <button onClick={() => followDone(x, addDays(7))} type="button">+1 week</button>
                        <button onClick={() => followDone(x, addDays(14))} type="button">+2 weeks</button>
                      </div>
                    </div>
                  </div>
                )}
                <footer>
                  <a href={'mailto:' + x.email} title="Send email"><Mail /></a>
                  <a href={'https://wa.me/' + (x.phone || '').replace(/\D/g, '')} target="_blank" rel="noreferrer" title="Chat on WhatsApp"><MessageCircle /></a>
                  {onAiAssist && <button className="crm-ai-btn" title="Score this lead and draft outreach with AI" onClick={() => runAssist(x)} type="button"><Sparkles /> AI assist</button>}
                  <button onClick={() => onEdit(x)} type="button">Open lead <ChevronRight /></button>
                  {onDelete && <button className="crm-del" title="Delete lead" onClick={() => onDelete(x)} type="button"><Trash2 /></button>}
                </footer>
              </article>
            ))}
          </div>
        )}
        {assist && <AiAssistModal assist={assist} onClose={() => setAssist(null)} />}
      </div>
    );
  }

  return (
    <div className="entity-view-container">
      {/* Machinery: a REVIEW QUEUE rather than a status filter. Only a chip
          that has machines behind it is shown, so the toolbar stays quiet
          when there is nothing for a person to do. */}
      {entity === 'machinery' && (
        <div className="crm-chips entity-status-chips">
          {[['all', 'All'], ...chipStatuses.map(id => [id, (MACHINERY_REVIEW_CHIPS.find(c => c.id === id) || {}).label || pretty(id)])]
            .filter(([id]) => id === 'all' || chipCounts(id) > 0)
            .map(([id, label]) => (
              <button
                key={id}
                className={'crm-chip ' + (chipFilter === id ? 'active' : '') + (id === 'all' ? '' : ' alert')}
                title={(MACHINERY_REVIEW_CHIPS.find(c => c.id === id) || {}).why}
                onClick={() => setChipFilter(id)}
               type="button">
                {label} <em>{chipCounts(id)}</em>
              </button>
            ))}
        </div>
      )}
      {isVehicleType && (
        <div className="crm-chips entity-status-chips">
          {[['all', 'All'], ...chipStatuses.map(s => [s, pretty(s)])].map(([id, label]) => (
            <button
              key={id}
              className={'crm-chip ' + (chipFilter === id ? 'active' : '')}
              onClick={() => setChipFilter(id)}
             type="button">
              {label} <em>{chipCounts(id)}</em>
            </button>
          ))}
          {noPhotosCount > 0 && (
            <button
              className={'crm-chip ' + (chipFilter === 'no_photos' ? 'active alert' : ' alert')}
              onClick={() => setChipFilter(chipFilter === 'no_photos' ? 'all' : 'no_photos')}
              title="Records whose photo gallery is empty"
             type="button">
              No photos <em>{noPhotosCount}</em>
            </button>
          )}
        </div>
      )}

      {isVehicleType && (
        <div className="entity-view-toolbar">
          <div className="entity-count-badge">
            {chipVisible.length === rows.length
              ? <><b>{rows.length}</b> {entity === 'vehicles' ? 'inventory vehicles' : 'website showroom listings'}</>
              : <><b>{chipVisible.length}</b> of {rows.length} shown{chipFilter !== 'all' ? ' · ' + (chipFilter === 'no_photos' ? 'no photos' : pretty(chipFilter)) : ''}</>}
          </div>
          <div className="view-mode-toggle">
            <button className={viewMode === 'table' ? 'active' : ''} onClick={() => setViewMode('table')} title="Table view" type="button">
              <List size={14} /> <span>Table</span>
            </button>
            <button className={viewMode === 'grid' ? 'active' : ''} onClick={() => setViewMode('grid')} title="Photo card grid view" type="button">
              <LayoutGrid size={14} /> <span>Photo Cards</span>
            </button>
          </div>
        </div>
      )}

      {isVehicleType && !chipVisible.length ? (
        <div className="crm-empty"><Search /><h3>No vehicles in this view</h3><p>Switch filters or add a new vehicle.</p></div>
      ) : isVehicleType && viewMode === 'grid' ? (
        <div className="vehicle-card-grid">
          {sortedRows.map(row => {
            const photos = extractPhotos(row);
            const cover = photos[0] || row.image || '/assets/ar7-mark-460.webp';
            return (
              <article key={row.id || row.stock_no} className="vcard">
                <div className="vcard-hero" role="button" tabIndex={0} aria-label="Open this vehicle's photo gallery" onClick={() => onViewGallery && onViewGallery(row)} onKeyDown={KEY_ACTIVATE(() => onViewGallery && onViewGallery(row))}>
                  <img width="820" height="550" src={cover} alt={`${row.make} ${row.model}${row.year?` ${row.year}`:''}`} loading="lazy" onError={imgFallback}  decoding="async"/>
                  <span className="vcard-photo-count"><Camera size={12} /> {photos.length} photos</span>
                  {onQuickPatch && statusOptions
                    ? statusPicker(row, row.status || 'available')
                    : <em className={'crm-status ' + statusClass(row.status || 'available')}>{pretty(row.status || 'available')}</em>}
                  <button className="vcard-expand" onClick={e => { e.stopPropagation(); onViewGallery && onViewGallery(row); }} title="Expand photo gallery" type="button">
                    <Maximize2 size={13} />
                  </button>
                </div>
                <div className="vcard-body">
                  <div className="vcard-top">
                    <span className="vcard-stock">{row.stock_no || 'AR7-STOCK'}</span>
                    <span className="vcard-loc">{row.location || 'Japan'}</span>
                  </div>
                  <h3>{row.year} {row.make} {row.model}</h3>
                  <div className="vcard-price">{row.price ? (typeof row.price === 'number' ? fmt(row.price) : row.price) : '—'}</div>
                  <div className="vcard-specs">
                    {row.km && <span>{row.km} km</span>}
                    {row.fuel && <span>{row.fuel}</span>}
                    {row.steering && <span>{row.steering}</span>}
                    {row.st && <span>{row.st}</span>}
                    {row.grade && <span>Grade {row.grade}</span>}
                  </div>
                  <div className="vcard-actions">
                    <button className="btn-photos" onClick={() => onManagePhotos && onManagePhotos(row)} type="button">
                      <Camera size={13} /> Manage Photos ({photos.length})
                    </button>
                    {onEdit && <button className="btn-edit" onClick={() => onEdit(row)} type="button">Edit</button>}
                    {onDelete && <button className="crm-del" title="Delete record" onClick={() => onDelete(row)} type="button"><Trash2 size={13} /></button>}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="crm-table-wrap">
          <table>
            <thead>
              <tr>
                {/* 2026-12-12 (owner: "i cant see the pics or previews of the
                    listed machines"): machinery rows carry a photograph too,
                    so the machinery desk gets the same thumbnail column the
                    car tabs have instead of a text-only list. */}
                {(isVehicleType || entity === 'machinery') && <th className="th-photo">Photo</th>}
                {tableColumns(entity).map(x => (
                  <th key={x}>
                    {isVehicleType ? (
                      <button
                        className={'th-sort' + (sort && sort.key === x ? ' sorted-' + sort.dir : '')}
                        onClick={() => toggleSort(x)}
                        title={'Sort by ' + columnLabel(x)}
                       type="button">
                        {columnLabel(x)}
                        <span className="th-sort-arrow">{sort && sort.key === x ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}</span>
                      </button>
                    ) : columnLabel(x)}
                  </th>
                ))}
                <th className="th-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {sortedRows.map(row => {
                // Every row with photos gets its thumbnails, machinery included
                // (its images are {src, rights} objects — see galleryPhotos).
                const photos = (isVehicleType || entity === 'machinery') ? galleryPhotos(row) : [];
                const cover = photos[0] || photoSrc(row.image) || '/assets/ar7-mark-460.webp';
                return (
                  <tr key={row.id || row.stock_no}>
                    {(isVehicleType || entity === 'machinery') && (
                      <td className="td-photo">
                        <div
                          className={photos.length ? 'table-thumb-wrap' : 'table-thumb-wrap is-empty'}
                          role="button"
                          tabIndex={0}
                          aria-label={photos.length ? `View ${photos.length} photo${photos.length === 1 ? '' : 's'}` : 'No photos on this record yet'}
                          onClick={() => onViewGallery && onViewGallery(row)}
                          onKeyDown={KEY_ACTIVATE(() => onViewGallery && onViewGallery(row))}
                          title={photos.length ? 'Click to view the photo gallery' : 'No photos yet — Manage Photos adds them'}
                        >
                          {photos.length
                            ? <img width="96" height="64" src={cover} alt="" loading="lazy" onError={imgFallback} decoding="async" />
                            /* No photograph yet: the AR7 mark holds the slot
                               (the same brand fallback the other desks use)
                               with a Camera badge, so the cell still reads as
                               a photo cell instead of a hole. */
                            : <span className="table-thumb-empty">
                                <img width="96" height="64" src="/assets/ar7-mark-460.webp" alt="" loading="lazy" decoding="async" />
                                <Camera aria-hidden="true" size={13} />
                              </span>}
                          <span className="thumb-count"><Camera size={10} /> {photos.length}</span>
                        </div>
                      </td>
                    )}
                    {tableColumns(entity).map(k => (
                      <td key={k}>
                        {k === 'status' && onQuickPatch && statusOptions
                          ? statusPicker(row, row.status)
                          : k === 'profit'
                            ? <em className={'crm-profit ' + profitTone(vehicleProfit(row))}>{vehicleProfit(row) > 0 ? '+' : ''}{fmt(vehicleProfit(row))}</em>
                            : k === 'margin'
                              ? <em className={'crm-margin ' + profitTone(vehicleMargin(row))}>{vehicleMargin(row).toFixed(1)}%</em>
                              : renderCell(k, row[k], fmt)}
                      </td>
                    ))}
                    <td className="crm-row-actions">
                      {/* A machine that is only in the website's built-in
                          catalogue has no database row yet: the only action
                          that applies is adding it to the desk. */}
                      {row._notInDesk ? (
                        <>
                          <span className="crm-not-in-desk" title="Live on the website from the built-in catalogue — add it to the desk to edit, photograph, unpublish or delete it">Website catalogue</span>
                          {onAddToDesk && <button className="crm-btn-publish" title="Create a desk record for this machine" onClick={() => onAddToDesk(row)} type="button"><Plus size={13} /> Add to desk</button>}
                        </>
                      ) : <>
                      {(isVehicleType || entity === 'machinery') && onManagePhotos && (
                        <button
                          className="crm-btn-photo"
                          onClick={() => onManagePhotos(row)}
                          title={entity === 'machinery' ? 'Manage machine photos and their rights basis' : 'Manage vehicle gallery photos'}
                          type="button"
                        >
                          <Camera size={13} /> Photos ({photos.length})
                        </button>
                      )}
                      {/* Machinery: taking a machine down is deliberate, so it
                          gets its own pair of buttons rather than being buried
                          in the edit form. Every machine is listed by default;
                          Unpublish is the only thing that hides one.
                          2026-11-13 (owner report: "manage photos button is
                          hidden"): five inline pills overflowed the sticky
                          actions cell and clipped Photos — the exact failure
                          RowActions was built for. Photos and Unpublish stay
                          visible, Edit is the menu's primary, and Archive +
                          Delete live in the labelled overflow menu. */}
                      {entity === 'machinery' && onPublish && onUnpublish && (
                        row.published === false
                          ? <button className="crm-btn-publish" onClick={() => onPublish(row)} title="Put this machine back on the website (confirmation required)" type="button"><Globe size={13} /> Publish</button>
                          : <button className="crm-del crm-del-labeled" onClick={() => onUnpublish(row)} title="Take this machine off the website. The record is kept, so it can be re-published at any time (confirmation required)." type="button"><Ban size={13} /> Unpublish</button>
                      )}
                      {entity === 'machinery' && (onEdit || onArchive || onDelete) ? (
                        <RowActions
                          className="mch-row-menu"
                          label={`More actions for ${row.name || row.ref || 'this machine'}`}
                          primary={onEdit ? { key: 'edit', label: 'Edit', title: 'Edit this machine', onSelect: () => onEdit(row) } : null}
                          items={[
                            onArchive && row.status !== 'Archived' && { key: 'archive', label: 'Archive', icon: <Archive size={13} />, danger: true,
                              title: 'Archive and unpublish this canonical machine record (confirmation required)', onSelect: () => onArchive(row) },
                            onDelete && { key: 'delete', label: 'Delete record', icon: <Trash2 size={13} />, danger: true,
                              title: 'Delete record (confirmation required)', onSelect: () => onDelete(row) }
                          ].filter(Boolean)}
                        />
                      ) : <>
                        {onEdit && <button onClick={() => onEdit(row)} type="button">Edit</button>}
                        {onDelete && <button className="crm-del" title="Delete record (confirmation required)" onClick={() => onDelete(row)} type="button"><Trash2 /></button>}
                      </>}
                      </>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function tableColumns(e) {
  return {
    listings: ['stock_no', 'make', 'model', 'year', 'price', 'status', 'location', 'published'],
    routes: ['country', 'port', 'transit', 'freight_base', 'duty_pct', 'published'],
    articles: ['title', 'category', 'date', 'read_min', 'published'],
    customers: ['name', 'country', 'status', 'total_spend', 'vehicles_bought'],
    vehicles: ['stock_no', 'make', 'model', 'year', 'vendor', 'price', 'profit', 'margin', 'status', 'steering'],
    quotes: ['quote_no', 'customer_name', 'vehicle', 'amount', 'status', 'valid_until'],
    shipments: ['tracking_no', 'vehicle', 'destination', 'vessel', 'status', 'eta', 'progress'],
    tasks: ['title', 'owner', 'priority', 'status', 'due_date'],
    goonet: ['stock_no', 'make', 'model', 'year', 'price', 'photo_count', 'quality_score', 'status', 'location', 'available'],
    // Added-by and published-by answer the owner's question directly: who put
    // this machine in the database, and who (or what) put it on the website.
    machinery: ['ref', 'type', 'brand', 'model', 'year', 'price_usd', 'status', 'photos', 'created_by_name', 'published_by_name', 'published']
  }[e] || [];
}

// ---- Profit math used by the inventory table and the Profit & sourcing tab.
export function vehicleCost(v) {
  return [v.cost_price, v.freight_cost, v.duty_cost, v.other_cost]
    .reduce((a, x) => a + (Number(x) || 0), 0);
}
export function vehicleProfit(v) {
  return (Number(v.price) || 0) - vehicleCost(v);
}
export function vehicleMargin(v) {
  const price = Number(v.price) || 0;
  return price > 0 ? (vehicleProfit(v) / price) * 100 : 0;
}
const profitTone = n => n > 0 ? 'crm-profit-pos' : (n < 0 ? 'crm-profit-neg' : '');

function renderCell(k, v, fmt = money) {
  if (['price', 'amount', 'total_spend', 'budget', 'price_usd'].includes(k)) {
    return typeof v === 'number' ? fmt(v) : (v ?? '—');
  }
  // Photos: how many show on the site. Every stored photo shows (2026-10-07),
  // so the count is the gallery; the extra line flags photos whose provenance
  // — the basis they were published under — has not been recorded yet.
  if (k === 'photos') {
    const list = Array.isArray(v) ? v : [];
    const unlabelled = list.filter(p => typeof p === 'object' && !String(p?.rights || '').trim()).length;
    if (!list.length) return <em className="crm-status dormant" title="No photos yet — the machine lists without one">none</em>;
    return (
      <span className="crm-photo-cell">
        <Camera size={11} /> {list.length}
        {unlabelled > 0 && (
          <em className="crm-status dormant" title={`${unlabelled} photo(s) have no basis recorded — they still publish; record where they came from`}>
            {unlabelled} to label
          </em>
        )}
      </span>
    );
  }
  // Attribution. 'auto' means the import gates passed and the machine
  // published itself — no person clicked Publish.
  if (k === 'created_by_name') {
    return v ? <span title="Who added this machine">{v}</span> : <span className="crm-cell-muted">—</span>;
  }
  if (k === 'published_by_name') {
    if (!v) return <span className="crm-cell-muted" title="Not on the website">—</span>;
    return <span title="Who (or what) put this machine on the website">{v}</span>;
  }
  if (['valid_until', 'eta', 'due_date', 'next_follow_up'].includes(k)) {
    const overdue = isOverdue(v) && k !== 'valid_until';
    return <span className={overdue ? 'crm-cell-overdue' : ''}>{date(v)}</span>;
  }
  if (['status', 'priority'].includes(k)) return <em className={'crm-status ' + statusClass(v)}>{pretty(v)}</em>;
  if (k === 'published') {
    return v === false
      ? <em className="crm-status dormant">Hidden</em>
      : <em className="crm-status active">Live</em>;
  }
  if (k === 'progress') return <span className="table-progress"><i style={{ width: v + '%' }} /><b>{v}%</b></span>;
  // Vessel names link to live AIS position on VesselFinder — free, no API
  // key, no account. stopPropagation keeps the row's edit click intact.
  if (k === 'vessel') {
    if (!v) return <span className="crm-cell-muted">—</span>;
    return (
      <span className="crm-vessel-cell">
        {v}
        <a href={vesselTrackUrl(v)} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}
          title="Live vessel position on VesselFinder (free AIS tracking)">
          <ExternalLink size={11} /> Track
        </a>
      </span>
    );
  }
  return v ?? '—';
}

// ---------------------------------------------------------------------
//  Profit & sourcing — upgraded profit system with per-vendor breakdown.
// ---------------------------------------------------------------------
function sourcingCsv(rows) {
  const esc = v => {
    if (v == null) return '';
    if (typeof v === 'object') v = JSON.stringify(v);
    const s = String(v);
    return /[\",\n]/.test(s) ? '\"' + s.replaceAll('\"', '\"\"') + '\"' : s;
  };
  const head = ['Stock no.', 'Vehicle', 'Vendor', 'Purchase cost', 'Freight', 'Duty', 'Other costs', 'Total cost', 'Selling price', 'Profit', 'Margin %', 'Status'];
  const body = (rows || []).map(v => {
    const hasCost = vehicleCost(v) > 0;
    const profit = hasCost ? vehicleProfit(v) : null;
    const margin = hasCost ? vehicleMargin(v) : null;
    return [
      v.stock_no || '', `${v.year || ''} ${v.make || ''} ${v.model || ''}`.trim(), v.vendor || 'Other',
      v.cost_price || 0, v.freight_cost || 0, v.duty_cost || 0, v.other_cost || 0,
      hasCost ? vehicleCost(v).toFixed(2) : '', Number(v.price) || 0,
      profit === null ? '' : profit.toFixed(2),
      margin === null ? '' : margin.toFixed(1),
      v.status || 'available'
    ].map(esc).join(',');
  });
  const csv = [head.join(','), ...body].join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `ar7-sourcing-profit-${todayKey()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function SourcingView({ rows, onOpenInventory }) {
  const { fmt } = useCurrency();
  const withCost = (rows || []).filter(v => vehicleCost(v) > 0);
  const inventoryValue = rows.reduce((a, v) => a + (Number(v.price) || 0), 0);
  const totalCost = withCost.reduce((a, v) => a + vehicleCost(v), 0);
  const totalProfit = withCost.reduce((a, v) => a + vehicleProfit(v), 0);
  const avgMargin = totalCost > 0 ? (totalProfit / (totalCost + totalProfit)) * 100 : 0;

  const byVendor = {};
  (rows || []).forEach(v => {
    const key = v.vendor || 'Other';
    (byVendor[key] = byVendor[key] || []).push(v);
  });
  const vendorRows = Object.entries(byVendor).map(([vendor, list]) => {
    const priced = list.filter(x => Number(x.price) > 0);
    const units = list.length;
    const value = priced.reduce((a, x) => a + (Number(x.price) || 0), 0);
    const cost = list.filter(vehicleCost).reduce((a, x) => a + vehicleCost(x), 0);
    const profit = list.filter(vehicleCost).reduce((a, x) => a + vehicleProfit(x), 0);
    const margin = value > 0 ? (profit / value) * 100 : 0;
    return { vendor, units, value, cost, profit, margin };
  }).sort((a, b) => b.profit - a.profit);

  return (
    <div className="crm-sourcing">
      <div className="crm-page-head">
        <div><p>Every vehicle's purchase cost, freight, duty and other costs vs. its selling price — with a per-vendor breakdown.</p></div>
        <div className="crm-tools">
          <button onClick={() => sourcingCsv(rows)} title="Download per-vehicle profit report as CSV" type="button">CSV <Download size={14} /></button>
          <button onClick={onOpenInventory} type="button">Open inventory <ChevronRight /></button>
        </div>
      </div>

      <div className="crm-kpis">
        {[
          [CarFront, 'Vehicles tracked', rows.length, withCost.length + ' with full cost data', 'trend-blue'],
          [DollarSign, 'Stock value', fmt(inventoryValue), 'Sum of selling prices', 'trend-gold'],
          [Wallet, 'Total cost', fmt(totalCost), 'Purchase + freight + duty + other', 'trend-blue'],
          [TrendingUp, 'Potential profit', fmt(totalProfit), fmt(avgMargin) + ' avg margin', 'trend-green']
        ].map(([I, l, v, s, cls]) => (
          <article key={l} className={`kpi-card ${cls}`}>
            <i><I /></i><span>{l}</span><b>{v}</b><small>{s}</small>
          </article>
        ))}
      </div>

      {vendorRows.length > 0 && (
        <section className="crm-panel crm-span">
          <div className="crm-panel-head">
            <div><small>SOURCING VENDORS</small><h3>Profit by sourcing channel</h3></div>
          </div>
          <div className="crm-table-wrap">
            <table>
              <thead><tr>{['Vendor', 'Units', 'Stock value', 'Total cost', 'Profit', 'Margin'].map(h => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>
                {vendorRows.map(vr => (
                  <tr key={vr.vendor}>
                    <td><b>{vr.vendor}</b></td>
                    <td>{vr.units}</td>
                    <td>{fmt(vr.value)}</td>
                    <td>{fmt(vr.cost)}</td>
                    <td><em className={'crm-profit ' + profitTone(vr.profit)}>{vr.profit > 0 ? '+' : ''}{fmt(vr.profit)}</em></td>
                    <td><em className={'crm-margin ' + profitTone(vr.margin)}>{vr.margin.toFixed(1)}%</em></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="crm-panel crm-span">
        <div className="crm-panel-head">
          <div><small>PER-VEHICLE PROFIT</small><h3>Costs, price and margin</h3></div>
        </div>
        <div className="crm-table-wrap">
          <table>
            <thead><tr>{['Stock no.', 'Vehicle', 'Vendor', 'Cost', 'Price', 'Profit', 'Margin', 'Status'].map(h => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.map(v => {
                const hasCost = vehicleCost(v) > 0;
                const profit = hasCost ? vehicleProfit(v) : null;
                const margin = hasCost ? vehicleMargin(v) : null;
                return (
                  <tr key={v.id || v.stock_no}>
                    <td>{v.stock_no || '—'}</td>
                    <td><b>{v.year} {v.make} {v.model}</b></td>
                    <td>{v.vendor || 'Other'}</td>
                    <td>{hasCost ? fmt(vehicleCost(v)) : '—'}</td>
                    <td>{fmt(v.price)}</td>
                    <td>{profit === null ? '—' : <em className={'crm-profit ' + profitTone(profit)}>{profit > 0 ? '+' : ''}{fmt(profit)}</em>}</td>
                    <td>{margin === null ? '—' : <em className={'crm-margin ' + profitTone(margin)}>{margin.toFixed(1)}%</em>}</td>
                    <td><em className={'crm-status ' + statusClass(v.status || 'available')}>{pretty(v.status || 'available')}</em></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="crm-hint"><ShieldAlert size={13} /> Enter purchase cost, freight, duty and other costs in <b>Inventory</b> → Edit. Vehicles without cost data are excluded from profit totals so the books cannot be overstated.</p>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------
//  Japan car desk — manage cars imported from the Japanese dealer feed.
// ---------------------------------------------------------------------
export function GoonetStockView({ token, rows, profile, notify, onEdit, onDelete, onManagePhotos, onViewGallery, onPromote, onDelist, onRun, onResetBookmark, onCopyDiag, onRefresh, syncing, listings = [], vehicles = [] }) {
  const { fmt } = useCurrency();
  const [chip, setChip] = useState('all');
  const [query, setQuery] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [settingsForm, setSettingsForm] = useState(null);
  const [settingsBusy, setSettingsBusy] = useState(false);
  // On-demand importer search ("Toyota Alphard 2020") — submitted to the same
  // /api/goonet-sync run, which previews matches on Goo-net Exchange first
  // so the operator sees the count, price order, and can deselect cars.
  const [findQuery, setFindQuery] = useState('');
  const [findMaxPrice, setFindMaxPrice] = useState('');
  const [findSort, setFindSort] = useState('price_asc');
  const [searchPreview, setSearchPreview] = useState(null);
  const [selectedSearchIds, setSelectedSearchIds] = useState(() => new Set());
  // Per-car preview edits (owner, 2026-12-12): every photograph the source
  // gave us is shown with a tick, and the list price can be set before the
  // import writes anything. Keyed by goonet id, exactly like the selection,
  // so an edit can never land on another car.
  const [catalogEdits, setCatalogEdits] = useState({});
  const isAdmin = profile?.role === 'admin';

  // "Where has this car already been copied to?" is answered from the actual
  // records — the Website cars and Inventory lists the CRM already holds — not
  // just from the row's `promoted` flag. A car that reached the inventory is
  // then shown as added even on a database where the flag was never written,
  // which is exactly the state that made the owner press the button twice.
  const stockKey = r => String(r?.stock_no || r?.goonet_id || '').trim().toLowerCase();
  const listingKeys = useMemo(() => new Set(listings.map(stockKey).filter(Boolean)), [listings]);
  const vehicleKeys = useMemo(() => new Set(vehicles.map(stockKey).filter(Boolean)), [vehicles]);
  function promotionState(row) {
    const key = stockKey(row);
    // 'both' means both places: "both".includes('listings') is false, so the
    // flag is read as a token, never as a substring.
    const flag = String(row?.promoted || '').trim().toLowerCase();
    const flaggedWebsite = flag === 'both' || flag.includes('listings');
    const flaggedInventory = flag === 'both' || flag.includes('vehicles');
    const onWebsite = (key && listingKeys.has(key)) || flaggedWebsite;
    const inInventory = (key && vehicleKeys.has(key)) || flaggedInventory;
    return { onWebsite, inInventory, any: onWebsite || inInventory };
  }

  const [settingsError, setSettingsError] = useState(null);
  useEffect(() => {
    fetch('/api/settings', { headers: token ? { Authorization: 'Bearer ' + token } : {} })
      .then(r => { if (!r.ok) throw new Error('Could not load importer settings'); return r.json(); })
      .then(d => {
        setSettingsForm(d);
        setSettingsError(null);
        if (d?.goonet_max_price_jpy) setFindMaxPrice(prev => prev || String(d.goonet_max_price_jpy));
        if (d?.goonet_sort_order) setFindSort(d.goonet_sort_order);
      })
      .catch(e => { setSettingsForm({}); setSettingsError(e.message); });
  }, [token]);

  async function previewKeywordSearch(e) {
    if (e && e.preventDefault) e.preventDefault();
    const q = findQuery.trim();
    if (!q || syncing) return;
    const out = await onRun(q, {
      preview: true,
      maxPriceJpy: findMaxPrice.trim() || undefined,
      sort: findSort || 'price_asc'
    });
    if (out && out.preview) {
      const candidates = Array.isArray(out.candidates) ? out.candidates : [];
      setSearchPreview({ ...out, query: q, maxPriceJpy: findMaxPrice.trim(), sort: findSort });
      setSelectedSearchIds(new Set(candidates.map(c => String(c.goonet_id))));
      setCatalogEdits(Object.fromEntries(candidates.map(c => [String(c.goonet_id), {
        price: '',
        images: Array.isArray(c.images) && c.images.length ? c.images : (c.image ? [c.image] : [])
      }])));
    }
  }

  async function importSelectedSearchCars() {
    if (!searchPreview || syncing) return;
    const ids = [...selectedSearchIds];
    if (!ids.length) {
      notify('Select at least one car before importing.');
      return;
    }
    // Only what the operator actually changed travels: an untouched preview
    // imports exactly as the server understood it.
    const edits = {};
    for (const id of ids) {
      const edit = catalogEdits[id];
      if (!edit) continue;
      const price = Number(edit.price);
      const shown = (searchPreview.candidates || []).find(c => String(c.goonet_id) === id);
      const shownImages = Array.isArray(shown?.images) ? shown.images : [];
      const next = {};
      if (Number.isFinite(price) && price > 0) next.price_jpy = Math.round(price);
      if (Array.isArray(edit.images) && shownImages.length && edit.images.length !== shownImages.length) {
        next.images = edit.images;
      }
      if (Object.keys(next).length) edits[id] = next;
    }
    const out = await onRun(searchPreview.query, {
      selectedIds: ids,
      maxPriceJpy: searchPreview.maxPriceJpy || undefined,
      sort: searchPreview.sort || 'price_asc',
      limit: ids.length,
      ...(Object.keys(edits).length ? { catalogEdits: edits } : {})
    });
    if (out && !out.preview) {
      setSearchPreview(null);
      setSelectedSearchIds(new Set());
      setCatalogEdits({});
    }
  }

  const now = Date.now();
  const weekAgo = new Date(now - 7 * 864e5).toISOString();
  const counts = {
    all: rows.length,
    available: rows.filter(x => x.available !== false).length,
    newweek: rows.filter(x => x.available !== false && String(x.imported_at || '') >= weekAgo).length,
    delisted: rows.filter(x => x.available === false).length,
    promoted: rows.filter(x => promotionState(x).any).length
  };
  const filtered = rows.filter(x => {
    const hay = (x.make + ' ' + x.model + ' ' + (x.stock_no || '') + ' ' + x.year).toLowerCase();
    const okChip = chip === 'all' ? true
      : chip === 'available' ? x.available !== false
        : chip === 'newweek' ? (x.available !== false && String(x.imported_at || '') >= weekAgo)
          : chip === 'delisted' ? x.available === false
            : chip === 'promoted' ? promotionState(x).any : true;
    return okChip && (!query.trim() || hay.includes(query.trim().toLowerCase()));
  });

  async function saveSettings(e) {
    e.preventDefault();
    setSettingsBusy(true);
    try {
      await call('/api/settings', token, { method: 'PATCH', body: JSON.stringify(settingsForm) });
      notify('Importer settings saved — the next scheduled run uses them.');
    } catch (err) { notify(err.message); } finally { setSettingsBusy(false); }
  }

  // ---- Import assistant -----------------------------------------------------
  // Paste a small batch of Goo-net vehicle URLs, preview what the server makes
  // of each one, then import the ready ones. The preview is a server read of
  // the real page, never a client-supplied payload, and importing re-runs the
  // whole inspection before a single row is written — so a stale or edited
  // preview cannot smuggle a car in.
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [importPreview, setImportPreview] = useState(null);
  const [importResults, setImportResults] = useState(null);
  const [previewedText, setPreviewedText] = useState('');
  const importStale = importText.trim() !== previewedText;
  const readyCount = (importPreview?.preview || []).filter(x => x.status === 'ready').length;

  async function previewImport() {
    if (DEMO) { notify('The URL import assistant needs the live database — disabled in demo mode.'); return; }
    setImportBusy(true);
    setImportResults(null);
    try {
      const r = await call('/api/goonet-stock?action=preview_import', token, { method: 'POST', body: JSON.stringify({ action: 'preview_import', urls: importText }) });
      setImportPreview(r);
      setPreviewedText(importText.trim());
      notify(r.message || 'Preview ready.');
    } catch (e) { setImportPreview(null); notify(e.message); } finally { setImportBusy(false); }
  }

  async function confirmImport() {
    if (DEMO) { notify('The URL import assistant needs the live database — disabled in demo mode.'); return; }
    setImportBusy(true);
    try {
      const r = await call('/api/goonet-stock?action=import_urls', token, { method: 'POST', body: JSON.stringify({ action: 'import_urls', urls: importText }) });
      setImportResults(r);
      setImportPreview(null);
      setPreviewedText('');
      notify(r.message || 'Import finished.');
      if (onRefresh) await onRefresh();
    } catch (e) { notify(e.message); } finally { setImportBusy(false); }
  }

  const settingsFields = [
    ['goonet_search_url', 'Goo-net Exchange search page', 'Search results to crawl, e.g. https://www.goo-net-exchange.com/php/search/summary.php?b_to_b_price_min=1000000&b_to_b_price_max=3000000 (never add search_type — goo-net answers HTTP 500 to it)'],
    ['goonet_min_price_jpy', 'Minimum car price (JPY)', 'Leave blank for no lower limit; cars cheaper than this are skipped'],
    ['goonet_max_price_jpy', 'Maximum car price (JPY)', 'Leave blank for no ceiling; cars pricier than this are skipped before import'],
    ['goonet_min_photos', 'Minimum photos (quality gate)', 'Cars with fewer good photos are skipped'],
    ['goonet_min_year', 'Oldest model year', 'Cars older than this year are skipped'],
    ['goonet_max_new_per_run', 'Max new cars per run', 'Small batches keep the site fast on free hosting'],
    ['goonet_max_delist_per_run', 'Delist checks per run', 'How many existing cars are verified per run'],
    ['goonet_weekly_delist_limit', 'Weekly delist limit', 'Max older cars the weekly maintenance removes'],
    ['goonet_weekly_promote_limit', 'Weekly auto-promote limit', 'Max fresh cars promoted to the website per week'],
    ['goonet_max_promote_per_run', 'Auto-promote per run', 'Max fresh imports each run copies onward (blank = same as max new cars)'],
    ['goonet_jpy_usd_rate', 'JPY → USD rate', 'Used for estimated US prices']
  ];

  return (
    <div className="crm-goonet">
      <div className="crm-page-head">
        <div><p>Cars the Japan importer brought in (quality-gated photos). Delisted cars disappear from the website automatically. A car that is already on the website or in the inventory is marked as added, so nothing is ever copied twice.</p></div>
        <div className="crm-tools">
          <label><Search /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search Japan stock…" /></label>
          {filtered.length > 0 && <button onClick={() => exportCsv('goonet', filtered)} title="Download these records as CSV" type="button">CSV</button>}
          <button onClick={onRefresh} title="Refresh records" type="button"><RefreshCw /></button>
          <button className={showSettings ? 'active' : ''} onClick={() => setShowSettings(v => !v)} title="Importer rules and limits" type="button"><Settings /> Importer rules</button>
          {isAdmin && (
            <>
              <button className="crm-sync" onClick={onCopyDiag} title="Copy the stored parser diagnostic (the 2 KB markup sample from the last blocked/parse-miss run) — use it to fix the card parser" type="button">
                <ClipboardCopy size={13} /> <span className="crm-btn-label">Copy diagnostic</span>
              </button>
              <button className="crm-sync" onClick={onResetBookmark} title="Reset the crawler bookmark to page 1 — the next import run starts from the first listing page" type="button">
                <RotateCcw size={13} /> <span className="crm-btn-label">Reset bookmark</span>
              </button>
              <button className="crm-sync" onClick={onRun} disabled={syncing} title="Run one importer cycle now — crawls the next Goo-net page, quality-gates and imports" type="button">
                <Play className={syncing ? 'crm-sync-spin' : ''} size={13} /> <span className="crm-btn-label">{syncing ? 'Running…' : 'Run import now'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {isAdmin && (
        <form className="crm-goonet-ondemand" onSubmit={previewKeywordSearch}>
          <label className="crm-goonet-ondemand-q">
            <Search size={14} />
            <input value={findQuery} onChange={e => setFindQuery(e.target.value)} disabled={syncing}
              placeholder='Find a specific car on Goo-net Exchange — e.g. "Toyota Alphard 2020", "Lexus RX", "jimny", "prado 2018 2022"' />
          </label>
          <div className="crm-goonet-ondemand-filters">
            <label title="Optional JPY price ceiling for this search">
              <span>Max ¥</span>
              <input type="number" min={0} step={50000} value={findMaxPrice} disabled={syncing}
                placeholder="No cap" aria-label="Max price JPY"
                onChange={e => setFindMaxPrice(e.target.value)} />
            </label>
            <label title="Order matches by vehicle price">
              <span>Order</span>
              <select value={findSort} disabled={syncing} aria-label="Search sort order"
                onChange={e => setFindSort(e.target.value)}>
                <option value="price_asc">Low → high price</option>
                <option value="price_desc">High → low price</option>
                <option value="source">Listing order</option>
              </select>
            </label>
            <button className="crm-sync" type="submit" disabled={syncing || !findQuery.trim()}
              title="Preview matching cars first, sorted by price, so you can deselect any unwanted match before importing">
              <Search size={13} /> {syncing ? 'Searching…' : 'Search & preview'}
            </button>
          </div>
          <small>Previews matching cars first (sorted lowest price first) with nothing written yet — review the count and uncheck any car you want to skip before importing.</small>
        </form>
      )}

      {isAdmin && searchPreview && (
        <section className="crm-goonet-preview" aria-label="Goo-net search preview">
          <div className="crm-goonet-preview-head">
            <div>
              <b>
                {searchPreview.candidates?.length
                  ? `${searchPreview.candidates.length} car${searchPreview.candidates.length === 1 ? '' : 's'} ready to import for "${searchPreview.query}"`
                  : `No qualifying new cars ready for "${searchPreview.query}"`}
              </b>
              <small>
                {searchPreview.note}
                {searchPreview.alreadyKnown ? ` · ${searchPreview.alreadyKnown} already in stock` : ''}
                {searchPreview.rejected ? ` · ${searchPreview.rejected} filtered/skipped` : ''}
              </small>
            </div>
            <div className="crm-goonet-preview-actions">
              {searchPreview.candidates?.length > 0 && (
                <>
                  <span className="crm-goonet-sel-count">{selectedSearchIds.size} of {searchPreview.candidates.length} selected</span>
                  <button type="button" disabled={syncing || selectedSearchIds.size === searchPreview.candidates.length}
                    onClick={() => setSelectedSearchIds(new Set(searchPreview.candidates.map(c => String(c.goonet_id))))}>
                    Select all
                  </button>
                  <button type="button" disabled={syncing || selectedSearchIds.size === 0}
                    onClick={() => setSelectedSearchIds(new Set())}>
                    Deselect all
                  </button>
                  <button type="button" className="save" disabled={syncing || selectedSearchIds.size === 0}
                    onClick={importSelectedSearchCars}>
                    <Download size={13} /> {syncing ? 'Importing…' : `Import ${selectedSearchIds.size} selected car${selectedSearchIds.size === 1 ? '' : 's'}`}
                  </button>
                </>
              )}
              {/* "If I don't want to list any then cancel" — the Japan desk's
                  own cancel, named the way the other two desks name it. */}
              <button type="button" disabled={syncing}
                aria-label="Cancel preview"
                onClick={() => { setSearchPreview(null); setSelectedSearchIds(new Set()); setCatalogEdits({}); }}>
                <X size={13} /> Cancel preview
              </button>
            </div>
          </div>

          {searchPreview.candidates?.length > 0 && (
            <ul className="crm-goonet-preview-list">
              {searchPreview.candidates.map(car => {
                const cid = String(car.goonet_id);
                const checked = selectedSearchIds.has(cid);
                const thumb = car.image || car.images?.[0] || car.photos?.[0] || '';
                const jpyText = car.price_jpy ? '¥' + Number(car.price_jpy).toLocaleString() : 'Price N/A';
                const usdTextVal = car.price || (car.price_usd ? '$' + Number(car.price_usd).toLocaleString() : '');
                return (
                  <li key={cid} className={'crm-goonet-preview-card' + (checked ? ' selected' : '')}>
                    <label className="crm-scraper-check">
                      <input type="checkbox" checked={checked} disabled={syncing}
                        aria-label={`Select ${car.year || ''} ${car.make || ''} ${car.model || cid}`.trim()}
                        onChange={() => setSelectedSearchIds(cur => {
                          const next = new Set(cur);
                          if (next.has(cid)) next.delete(cid); else next.add(cid);
                          return next;
                        })} />
                    </label>
                    {thumb
                      ? <img src={thumb} alt={`${car.make || ''} ${car.model || ''}`.trim()} width={96} height={72} loading="lazy" decoding="async" />
                      : <span className="crm-status dormant">No photo</span>}
                    <div className="crm-scraper-copy">
                      <b>{[car.year, car.make, car.model].filter(Boolean).join(' ') || cid}{car.grade ? ` · ${car.grade}` : ''}</b>
                      <span className="crm-goonet-price-line">
                        <strong>{jpyText}</strong>
                        {usdTextVal ? ` (${usdTextVal})` : ''}
                        {car.stock_no ? ` · Stock #${car.stock_no}` : ''}
                      </span>
                      <span>
                        {[
                          car.km ? `${Number(car.km).toLocaleString()} km` : null,
                          car.fuel || null,
                          car.tr || null,
                          car.location || null,
                          `${car.photo_count ?? car.images?.length ?? 0} photos`,
                          car.quality_score ? `score ${car.quality_score}` : null
                        ].filter(Boolean).join(' · ')}
                      </span>
                      {(() => {
                        const edit = catalogEdits[cid] || { price: '', images: [] };
                        const allImages = Array.isArray(car.images) && car.images.length
                          ? car.images
                          : (car.image ? [car.image] : []);
                        if (!allImages.length) return null;
                        const kept = Array.isArray(edit.images) ? edit.images : allImages;
                        return (
                          <>
                            <div className="crm-goonet-photos" role="group" aria-label={`Photographs of ${car.make || 'this car'} — untick any you do not want imported`}>
                              {allImages.slice(0, 12).map(src => {
                                const on = kept.includes(src);
                                return (
                                  <button
                                    key={src}
                                    type="button"
                                    className={'crm-goonet-photo' + (on ? ' kept' : ' dropped')}
                                    aria-pressed={on}
                                    title={on ? 'Untick to leave this photograph out' : 'Tick to keep this photograph'}
                                    disabled={syncing}
                                    onClick={() => setCatalogEdits(prev => {
                                      const current = prev[cid] || { price: '', images: allImages };
                                      const nextImages = (current.images || allImages).includes(src)
                                        ? (current.images || allImages).filter(u => u !== src)
                                        : [...(current.images || allImages), src];
                                      return { ...prev, [cid]: { ...current, images: nextImages } };
                                    })}
                                  >
                                    <img src={src} alt="" width={52} height={38} loading="lazy" decoding="async" />
                                    {on && <Check size={11} />}
                                  </button>
                                );
                              })}
                            </div>
                            <p className="crm-goonet-photo-note">
                              {kept.length} of {allImages.length} photograph(s) will be imported
                            </p>
                            <label className="crm-goonet-price-edit">
                              <span>List price ¥</span>
                              <input
                                type="number"
                                min="1"
                                step="10000"
                                inputMode="numeric"
                                value={edit.price ?? ''}
                                placeholder={car.price_jpy ? String(Math.round(Number(car.price_jpy))) : 'source price'}
                                disabled={syncing}
                                aria-label={`List price in yen for ${car.make || ''} ${car.model || cid}`.trim()}
                                onChange={e => setCatalogEdits(prev => ({
                                  ...prev,
                                  [cid]: { price: e.target.value, images: (prev[cid]?.images) || allImages }
                                }))}
                              />
                              <small>blank keeps the source price</small>
                            </label>
                          </>
                        );
                      })()}
                      {car.goonet_url && (
                        <a href={car.goonet_url} target="_blank" rel="noopener noreferrer">
                          View on Goo-net <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {searchPreview.skipped?.length > 0 && (
            <details className="crm-goonet-preview-skipped">
              <summary>{searchPreview.skipped.length} car(s) excluded by price range, year or quality gate</summary>
              <ul>
                {searchPreview.skipped.slice(0, 12).map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            </details>
          )}
        </section>
      )}

      {showSettings && (
        <form className="crm-settings-form crm-goonet-settings" onSubmit={saveSettings}>
          <div className="crm-editor-fields">
            {settingsFields.map(([k, label, hint]) => (
              <label key={k}>
                {label}
                <input value={settingsForm?.[k] ?? ''} disabled={!isAdmin} onChange={e => setSettingsForm(v => ({ ...v, [k]: e.target.value }))} />
                <small>{hint}</small>
              </label>
            ))}
            <label>
              Where the stock comes from
              <select value={settingsForm?.goonet_source ?? 'goonet'} disabled={!isAdmin}
                onChange={e => setSettingsForm(v => ({ ...v, goonet_source: e.target.value }))}>
                <option value="goonet">Goo-net Exchange — needs the reader relay</option>
                <option value="sbtjapan">SBT Japan — reads directly, cheapest stock under $6,000</option>
              </select>
              <small>Switching source changes only where cars are read from — the price band, low→high order, quality gate and value pass are identical</small>
            </label>
            <label>
              Which price shelf to crawl
              <select value={settingsForm?.goonet_search_band ?? 'cheap'} disabled={!isAdmin}
                onChange={e => setSettingsForm(v => ({ ...v, goonet_search_band: e.target.value }))}>
                <option value="cheap">Under ¥1,000,000 — cheapest stock (default)</option>
                <option value="value">¥500,000–1,500,000 — budget best-sellers</option>
                <option value="mid">¥1,000,000–3,000,000 — the old band</option>
                <option value="custom">Custom — use the search page below</option>
              </select>
              <small>The crawler walks this shelf cheapest-first. The old ¥1–3M shelf is why dear cars kept appearing</small>
            </label>
            <label className="crm-check-field">
              <span>Watermark gate — never import a car whose photo carries a watermark or web address</span>
              <input type="checkbox" checked={(settingsForm?.goonet_watermark_gate ?? 'auto') !== 'off'} disabled={!isAdmin}
                onChange={e => setSettingsForm(v => ({ ...v, goonet_watermark_gate: e.target.checked ? 'auto' : 'off' }))} />
            </label>
            <label className="crm-check-field">
              <span>Value pass — demote cars that are poor value for their age and mileage</span>
              <input type="checkbox" checked={settingsForm?.goonet_deal_scout !== 'false'} disabled={!isAdmin}
                onChange={e => setSettingsForm(v => ({ ...v, goonet_deal_scout: e.target.checked ? 'true' : 'false' }))} />
            </label>
            <label>
              Car price order (crawler & search)
              <select value={settingsForm?.goonet_sort_order ?? 'price_asc'} disabled={!isAdmin}
                onChange={e => setSettingsForm(v => ({ ...v, goonet_sort_order: e.target.value }))}>
                <option value="price_asc">Low → high price (default)</option>
                <option value="price_desc">High → low price</option>
                <option value="source">Goo-net page order</option>
              </select>
              <small>Lowest-priced cars import first by default</small>
            </label>
            <label className="crm-check-field">
              <span>Auto-promote passing imports (each run + weekly sweep)</span>
              <input type="checkbox" checked={(settingsForm?.goonet_auto_promote ?? 'true') === 'true'} disabled={!isAdmin}
                onChange={e => setSettingsForm(v => ({ ...v, goonet_auto_promote: e.target.checked ? 'true' : 'false' }))} />
            </label>
            <label>
              Auto-promote destination
              <select value={settingsForm?.goonet_auto_promote_target ?? 'both'} disabled={!isAdmin}
                onChange={e => setSettingsForm(v => ({ ...v, goonet_auto_promote_target: e.target.value }))}>
                <option value="both">Website + CRM inventory (both)</option>
                <option value="listings">Website only</option>
                <option value="vehicles">CRM inventory only</option>
              </select>
              <small>Where a passing import is copied the moment it lands</small>
            </label>
          </div>
          <footer>
            {isAdmin
              ? <button className="save" disabled={settingsBusy} type="submit"><Save /> {settingsBusy ? 'Saving…' : 'Save importer rules'}</button>
              : <p className="crm-hint"><ShieldAlert size={13} /> Only administrators can change importer rules.</p>}
          </footer>
        </form>
      )}

      {isAdmin && (
        <div className="crm-goonet-import">
          <button className={'crm-import-toggle' + (showImport ? ' open' : '')} onClick={() => setShowImport(v => !v)}
            title="Paste dealer vehicle URLs, preview the verified data, then import into the Japan car desk" type="button">
            <Link2 size={13} /> Import from Goo-net URLs
            <em>{showImport ? 'Hide' : 'Paste a link'}</em>
          </button>
          {showImport && (
            <div className="crm-import-body">
              <p className="crm-hint">
                Paste up to 5 Goo-net vehicle URLs, one per line. The server reads each page, decodes it and applies the
                photo/quality rules below — <b>nothing is written until you press Import</b>, and imported cars stay
                unpromoted until you publish them from the table.
              </p>
              <textarea value={importText} rows={3} spellCheck={false}
                onChange={e => setImportText(e.target.value)}
                placeholder={'https://www.goo-net.com/usedcar/spread/goo/15/…html\nhttps://www.goo-net.com/usedcar/spread/goo/16/…html'} />
              <div className="crm-import-actions">
                <button onClick={previewImport} disabled={importBusy || !importText.trim()} type="button">
                  <Search size={13} /> {importBusy ? 'Checking…' : 'Preview'}
                </button>
                <button className="save" onClick={confirmImport} disabled={importBusy || !readyCount || importStale}
                  title={importStale ? 'Preview this URL list first — the server re-reads every page on import anyway' : 'Import the cars that passed the preview'} type="button">
                  <Download size={13} /> {readyCount ? `Import ${readyCount} car${readyCount > 1 ? 's' : ''}` : 'Import'}
                </button>
                <button onClick={() => { setImportText(''); setImportPreview(null); setImportResults(null); setPreviewedText(''); }} disabled={importBusy} type="button">
                  <X size={13} /> Clear
                </button>
                {importStale && importText.trim() && <small className="crm-hint">URL list changed — preview again before importing.</small>}
              </div>

              {importPreview?.rejected?.length > 0 && (
                <ul className="crm-import-rejected">
                  {importPreview.rejected.map((x, i) => (
                    <li key={i}><b>{String(x.input || '').slice(0, 72)}</b> — {x.reason}</li>
                  ))}
                </ul>
              )}

              {importPreview?.preview?.length > 0 && (
                <div className="crm-table-wrap">
                  <table>
                    <thead>
                      <tr><th>Status</th><th>Vehicle</th><th>Year</th><th>Km</th><th>Price</th><th>Photos</th><th>Quality</th><th>What the server found</th></tr>
                    </thead>
                    <tbody>
                      {importPreview.preview.map((x, i) => (
                        <tr key={i}>
                          <td><em className={'crm-status ' + (x.status === 'ready' ? 'active' : 'dormant')}>{x.status}</em></td>
                          <td><b>{x.make || '?'} {x.model || ''}</b><br /><small>{x.title || x.stock_id}</small></td>
                          <td>{x.year || '—'}</td>
                          <td>{x.km ? x.km + ' km' : '—'}</td>
                          <td>{x.price || (x.price_jpy ? '¥' + Number(x.price_jpy).toLocaleString() : '—')}</td>
                          <td>{x.photo_count ?? 0}</td>
                          <td>{x.quality ? (x.quality.pass ? 'pass' : 'fail') : '—'}{x.quality?.score ? ' · ' + x.quality.score : ''}</td>
                          <td>{x.reason || (x.missing_fields?.length ? 'missing: ' + x.missing_fields.join(', ') : 'verified against the live page')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {importResults?.results?.length > 0 && (
                <div className="crm-import-results">
                  <b>{importResults.message}</b>
                  <ul>
                    {importResults.results.map((x, i) => (
                      <li key={i} className={'import-' + x.status}>
                        <em className={'crm-status ' + (x.status === 'imported' ? 'active' : 'dormant')}>{x.status}</em>
                        {x.make ? `${x.make} ${x.model}` : (x.stock_id || 'unknown car')}
                        {x.status === 'imported' && ' — now in the table below; publish it when you are ready'}
                        {x.reason ? ' — ' + x.reason : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="crm-chips">
        {[['all', 'All'], ['available', 'Available'], ['newweek', 'New this week'], ['promoted', 'Promoted'], ['delisted', 'Delisted']].map(([id, label]) => (
          <button key={id} type="button" className={'crm-chip ' + (chip === id ? 'active' : '') + (id === 'delisted' && counts.delisted > 0 ? ' alert' : '')} onClick={() => setChip(id)}>
            {label} <em>{counts[id]}</em>
          </button>
        ))}
      </div>

      {!filtered.length ? (
        <div className="crm-empty"><Search /><h3>No imported cars in this view</h3><p>{rows.length ? 'Try another filter or search.' : 'Run the importer or add a car manually with Add.'}</p></div>
      ) : (
        /* `crm-cards-sm`: below 700px each row becomes a labelled card (see
           crm.css), because an 11-column table cannot fit a phone — the row's
           actions would otherwise have to be hunted for by scrolling sideways. */
        <div className="crm-table-wrap crm-cards-sm">
          <table>
            <thead>
              <tr>
                <th className="th-photo">Photo</th>
                <th>Stock no.</th><th>Vehicle</th><th>Year</th><th>Km</th><th>Price</th>
                <th>Photos</th><th>Quality</th><th>Status</th><th>Promoted</th><th>Imported</th>
                <th className="th-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(row => {
                const photos = extractPhotos(row);
                const cover = photos[0] || row.image || '/assets/ar7-mark-460.webp';
                const importDate = row.imported_at ? new Date(row.imported_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '—';
                const promo = promotionState(row);
                const ref = row.stock_no || row.goonet_id || '';
                return (
                  <tr key={row.id || row.stock_no} className={row.available === false ? 'row-muted' : ''}>
                    <td className="td-photo" data-label="Photo">
                      <div className="table-thumb-wrap" role="button" tabIndex={0} aria-label="View photos" onClick={() => onViewGallery && onViewGallery(row)} onKeyDown={KEY_ACTIVATE(() => onViewGallery && onViewGallery(row))} title="Click to view photos">
                        <img width="96" height="64" src={cover} alt="" loading="lazy" onError={imgFallback}  decoding="async"/>
                        <span className="thumb-count"><Camera size={10} /> {photos.length}</span>
                      </div>
                    </td>
                    <td data-label="Stock no.">{row.stock_no || row.goonet_id || '—'}</td>
                    <td data-label="Vehicle" className="crm-cell-title"><b>{row.make} {row.model}</b></td>
                    <td data-label="Year">{row.year || '—'}</td>
                    <td data-label="Km">{row.km ? row.km + ' km' : '—'}</td>
                    <td data-label="Price">{row.price || (row.price_usd ? fmt(row.price_usd) : '—')}</td>
                    <td data-label="Photos">{row.photo_count ?? photos.length}</td>
                    <td data-label="Quality"><span className="crm-score" title="Quality score set by the importer"><b>{row.quality_score ?? '—'}</b><i style={{ width: Math.min(100, row.quality_score || 0) + '%' }} /></span></td>
                    <td data-label="Status">
                      {row.available === false
                        ? <em className="crm-status dormant">Delisted</em>
                        : <em className={'crm-status ' + statusClass(row.status || 'New Arrival')}>{row.status || 'New Arrival'}</em>}
                    </td>
                    <td data-label="Promoted">
                      {promo.any
                        ? <em className="crm-status active" title={[
                          promo.onWebsite ? 'On the website (Website cars)' : null,
                          promo.inInventory ? 'In CRM inventory (Inventory)' : null
                        ].filter(Boolean).join(' · ')}>
                          {promo.onWebsite && promo.inInventory ? 'Website + inventory' : promo.inInventory ? 'In inventory' : 'On website'}
                        </em>
                        : <em className="crm-status">—</em>}
                    </td>
                    <td data-label="Imported">{importDate}</td>
                    <td className="crm-row-actions" data-label="Actions">
                      {/* 2026-10-11: Edit is the first control in the pinned cell
                          and the rest live in a labelled overflow menu — see
                          <RowActions>. Six inline pills made Edit the control
                          clipped at the right edge of the scroller at every
                          viewport (measured: 43px past the visible area). */}
                      <RowActions
                        className="goonet-actions"
                        label={`More actions for ${row.make || ''} ${row.model || ''} ${ref}`.trim()}
                        primary={{ key: 'edit', label: 'Edit', title: `Edit ${ref || 'this car'}`, onSelect: () => onEdit(row) }}
                        items={[
                          promo.onWebsite
                            ? { key: 'website', label: 'On website (already published)', icon: <Check size={13} />, disabled: true, className: 'is-added',
                                title: `Already on the website${ref ? ' (stock ' + ref + ')' : ''} — find it in the Website cars tab; Edit changes it there.` }
                            : { key: 'website', label: 'Publish to website', icon: <Globe size={13} />, disabled: row.available === false,
                                title: 'Publish this car on the website (Japan stock page + inventory)', onSelect: () => onPromote(row, 'listings') },
                          promo.inInventory
                            ? { key: 'inventory', label: 'In inventory (already added)', icon: <Check size={13} />, disabled: true, className: 'is-added',
                                title: `Already in CRM inventory${ref ? ' (stock ' + ref + ')' : ''} — find it in the Inventory tab.` }
                            : { key: 'inventory', label: 'Copy to inventory', icon: <CarFront size={13} />, disabled: row.available === false,
                                title: 'Copy this car into CRM inventory', onSelect: () => onPromote(row, 'vehicles') },
                          { key: 'photos', label: 'Manage photos', icon: <Camera size={13} />,
                            title: 'Manage photo gallery', onSelect: () => onManagePhotos && onManagePhotos(row) },
                          { divider: true },
                          row.available !== false
                            ? { key: 'delist', label: 'Delist from website', icon: <Ban size={13} />, danger: true,
                                title: 'Delist (remove from the website; the record is kept)', onSelect: () => onDelist(row) }
                            : { key: 'relist', label: 'Re-list on website', icon: <Check size={13} />,
                                title: 'Re-list on the website', onSelect: () => onDelist(row) },
                          onDelete && { key: 'delete', label: 'Delete record', icon: <Trash2 size={13} />, danger: true,
                            title: 'Delete this record permanently — asks for confirmation', onSelect: () => onDelete(row) }
                        ]}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!isAdmin && <p className="crm-hint"><ShieldAlert size={13} /> Moving cars to the website or inventory needs the “Edit the public website” permission — ask an administrator.</p>}
      {isAdmin && <p className="crm-hint"><Check size={13} /> “On website” and “In inventory” mean the car is already there; the Inventory tab and the Website cars tab hold the copy, and the Promoted column says which.</p>}
    </div>
  );
}

function ActivityView({ rows }) {
  return (
    <div className="crm-activity">
      <div className="crm-page-head"><p>A complete audit trail across sales, photos, operations and security.</p></div>
      {rows.map((x, i) => (
        <article key={x.id}>
          <i><Activity /></i>
          <div>
            <b>{x.action}</b>
            <span>{x.actor} · {new Date(x.created_at).toLocaleString()}</span>
          </div>
          <em>{pretty(x.entity_type)}</em>
          {i < rows.length - 1 && <u />}
        </article>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------
//  Vehicle Photo Manager Modal
// ---------------------------------------------------------------------
export function VehiclePhotoManager({ entity, row, token = null, onClose, onSave }) {
  const initialPhotos = useMemo(() => extractPhotos(row), [row]);
  const [photos, setPhotos] = useState(initialPhotos);
  const [newUrl, setNewUrl] = useState('');
  const [batchText, setBatchText] = useState('');
  const [showBatch, setShowBatch] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState('');
  const [zoomImg, setZoomImg] = useState(null);

  const addPhoto = url => {
    const clean = url.trim();
    if (!clean) return;
    if (photos.includes(clean)) return;
    setPhotos([...photos, clean]);
    setNewUrl('');
  };

  const addBatch = () => {
    const urls = batchText
      .split(/[\n,]+/)
      .map(s => s.trim())
      .filter(s => s && !photos.includes(s));
    if (urls.length) {
      setPhotos([...photos, ...urls]);
      setBatchText('');
      setShowBatch(false);
    }
  };

  const applyPreset = presetId => {
    const p = PHOTO_PRESETS.find(x => x.id === presetId);
    if (!p) return;
    const combined = [...photos];
    p.photos.forEach(ph => {
      if (!combined.includes(ph)) combined.push(ph);
    });
    setPhotos(combined);
    setSelectedPreset('');
  };

  const setCover = idx => {
    if (idx === 0) return;
    const item = photos[idx];
    const rest = photos.filter((_, i) => i !== idx);
    setPhotos([item, ...rest]);
  };

  const move = (from, to) => {
    if (to < 0 || to >= photos.length) return;
    const copy = [...photos];
    const [moved] = copy.splice(from, 1);
    copy.splice(to, 0, moved);
    setPhotos(copy);
  };

  const removePhoto = idx => {
    setPhotos(photos.filter((_, i) => i !== idx));
  };

  const handleSave = () => {
    onSave(photos);
  };

  return (
    <div className="crm-modal-bg" onMouseDown={onClose}>
      <div className="crm-photo-modal" onMouseDown={e => e.stopPropagation()}>
        <header className="photo-modal-head">
          <div>
            <small>VEHICLE PHOTO MANAGEMENT · {entity.toUpperCase()}</small>
            <h2>{row.year || ''} {row.make || ''} {row.model || row.stock_no || 'Vehicle'}</h2>
            <p className="photo-modal-subtitle">
              Stock #{row.stock_no || '—'} · {photos.length} photo{photos.length === 1 ? '' : 's'} in gallery
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close"><X /></button>
        </header>

        <div className="photo-modal-body">
          {/* Add Photos Section */}
          <section className="photo-add-panel">
            <div className="photo-add-row">
              <label className="photo-url-input">
                <Camera size={14} />
                <input
                  type="text"
                  placeholder="Paste image path or URL (e.g. /assets/gallery/audi-r8-v10-01.webp or https://…)"
                  value={newUrl}
                  onChange={e => setNewUrl(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addPhoto(newUrl); } }}
                />
              </label>
              <button type="button" className="crm-btn-add-photo" onClick={() => addPhoto(newUrl)} disabled={!newUrl.trim()}>
                <Plus size={14} /> Add Photo
              </button>
            </div>

            <div className="photo-preset-row">
              <div className="preset-picker">
                <Images size={13} />
                <select value={selectedPreset} onChange={e => applyPreset(e.target.value)}>
                  <option value="" disabled>Import from AR7 Stock Photo Library…</option>
                  {PHOTO_PRESETS.map(p => (
                    <option key={p.id} value={p.id}>+ {p.label}</option>
                  ))}
                </select>
              </div>
              <button type="button" className="btn-batch-toggle" onClick={() => setShowBatch(!showBatch)}>
                <Layers size={13} /> {showBatch ? 'Hide Batch' : 'Batch URLs'}
              </button>
            </div>

            {showBatch && (
              <div className="photo-batch-box">
                <label>
                  <span>PASTE MULTIPLE IMAGE URLS (ONE PER LINE OR COMMA-SEPARATED)</span>
                  <textarea
                    rows={3}
                    value={batchText}
                    onChange={e => setBatchText(e.target.value)}
                    placeholder="/assets/gallery/lexus-lc-500-01.webp&#10;/assets/gallery/lexus-lc-500-02.webp&#10;/assets/gallery/lexus-lc-500-03.webp"
                  />
                </label>
                <div className="batch-actions">
                  <button type="button" className="crm-btn-add-photo" onClick={addBatch}>Import URLs</button>
                  <button type="button" className="crm-ghost-btn" onClick={() => setShowBatch(false)}>Cancel</button>
                </div>
              </div>
            )}
          </section>

          {/* Current Gallery Grid */}
          <section className="photo-gallery-section">
            <div className="section-title-bar">
              <h3>Gallery Photos <em>(First photo is the main cover photo)</em></h3>
              <small>Drag or use arrows to reorder</small>
            </div>

            {!photos.length ? (
              <div className="photo-empty-state">
                <Camera size={36} />
                <h4>No photos assigned</h4>
                <p>Add image URLs above or import a photo set from the AR7 stock library.</p>
              </div>
            ) : (
              <div className="photo-grid">
                {photos.map((src, idx) => (
                  <div key={src + idx} className={`photo-card ${idx === 0 ? 'is-cover' : ''}`}>
                    <div className="photo-thumb-container" role="button" tabIndex={0} aria-label="Zoom this photo" onClick={() => setZoomImg(src)} onKeyDown={KEY_ACTIVATE(() => setZoomImg(src))}>
                      <img width="164" height="110" src={src} alt={`${row.make} ${row.model}${row.year?` ${row.year}`:''} — photo ${idx + 1}`} loading="lazy" onError={imgFallback}  decoding="async"/>
                      {idx === 0 && <span className="cover-badge"><Star size={11} /> COVER PHOTO</span>}
                      <span className="photo-index">#{idx + 1}</span>
                    </div>

                    <div className="photo-card-actions">
                      {idx !== 0 && (
                        <button type="button" className="btn-make-cover" onClick={() => setCover(idx)} title="Set as primary cover photo">
                          <Star size={12} /> Set Cover
                        </button>
                      )}
                      <div className="reorder-btns">
                        <button type="button" disabled={idx === 0} onClick={() => move(idx, idx - 1)} title="Move left">
                          <MoveLeft size={13} />
                        </button>
                        <button type="button" disabled={idx === photos.length - 1} onClick={() => move(idx, idx + 1)} title="Move right">
                          <MoveRight size={13} />
                        </button>
                      </div>
                      <button type="button" className="btn-del-photo" onClick={() => removePhoto(idx)} title="Remove photo">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Which photographs are the cabin ("sit inside the car"), and the
              free phone-panorama route to the best version of it. */}
          {entity !== 'machinery' && (
            <CrmCabin
              token={token}
              stock={row.stock_no || row.goonet_id || row.id}
              photos={photos}
            />
          )}

          {/* Photo → 3D (2026-11-28). Only vehicles: a machine has no
              photographs on a public URL to reconstruct from. */}
          {entity !== 'machinery' && (
            <CrmModel3D
              token={token}
              stock={row.stock_no || row.goonet_id || row.id}
              images={photos.filter(src => /^https?:/i.test(src)).slice(0, 4)}
              publicHref={row.stock_no ? `/vehicle/${encodeURIComponent(row.stock_no)}` : null}
            />
          )}
        </div>

        <footer className="photo-modal-foot">
          <div className="photo-foot-info">
            <span>Primary image will sync to: <code>{photos[0] || 'None'}</code></span>
          </div>
          <div className="photo-foot-actions">
            <button type="button" className="crm-ghost-btn" onClick={onClose}>Cancel</button>
            <button type="button" className="crm-save-btn" onClick={handleSave}>
              <Save size={14} /> Save {photos.length} Photo{photos.length === 1 ? '' : 's'}
            </button>
          </div>
        </footer>

        {zoomImg && (
          <div className="photo-zoom-overlay" aria-hidden="true" onClick={() => setZoomImg(null)}>
            <div className="zoom-content" onClick={e => e.stopPropagation()}>
              <img width="620" height="400" src={zoomImg} alt="Preview"  loading="lazy" decoding="async"/>
              <button type="button" className="zoom-close" onClick={() => setZoomImg(null)}><X size={18} /></button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
//  Vehicle Gallery Lightbox Modal
// ---------------------------------------------------------------------
export function VehicleGalleryModal({ row, onClose, onManagePhotos }) {
  // Machinery rows store {src, rights} — galleryPhotos() hands every consumer a
  // URL, so the modal can never receive an object where an <img src> belongs.
  const photos = useMemo(() => galleryPhotos(row), [row]);
  const [activeIdx, setActiveIdx] = useState(0);
  const panelRef = useRef(null);
  const closeRef = useRef(null);
  const restoreRef = useRef(null);

  // 2026-12-12: the gallery is a dialog, not a decorated div — focus moves into
  // it, Tab stays inside it, Escape closes it and focus returns to the row
  // action that opened it. The public viewer follows the same contract, so a
  // keyboard operator's muscle memory works in both places.
  useEffect(() => {
    restoreRef.current = document.activeElement;
    closeRef.current?.focus();
    const root = document.documentElement;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = '';
      const back = restoreRef.current;
      if (back && document.contains(back)) { try { back.focus(); } catch { /* element gone */ } }
    };
  }, []);

  useEffect(() => {
    const handleKey = e => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key === 'ArrowLeft') setActiveIdx(i => (i - 1 + photos.length) % photos.length);
      if (e.key === 'ArrowRight') setActiveIdx(i => (i + 1) % photos.length);
      if (e.key !== 'Tab' || !panelRef.current) return;
      const focusables = panelRef.current.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [photos, onClose]);

  const current = photos[activeIdx] || photoSrc(row.image) || '/assets/ar7-mark-460.webp';

  return (
    <div className="crm-modal-bg crm-lightbox-bg" onClick={onClose}>
      <div
        className="crm-lightbox"
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={`${row.year || ''} ${row.make || ''} ${row.model || row.stock_no || 'Vehicle'} — photo gallery`}
        onClick={e => e.stopPropagation()}
      >
        <header className="lightbox-head">
          <div>
            <b>{row.year || ''} {row.make || ''} {row.model || row.stock_no || 'Vehicle Gallery'}</b>
            <small aria-live="polite">Stock #{row.stock_no || '—'} · Photo {activeIdx + 1} of {photos.length || 1}</small>
          </div>
          <div className="lightbox-head-btns">
            {onManagePhotos && (
              <button type="button" className="btn-lightbox-manage" onClick={onManagePhotos}>
                <Camera size={14} /> Manage Photos
              </button>
            )}
            <button type="button" className="btn-lightbox-close" ref={closeRef} onClick={onClose} aria-label="Close the photo gallery"><X size={18} /></button>
          </div>
        </header>

        <div className="lightbox-main">
          <img width="620" height="400" src={current} alt={`${row.make} ${row.model}${row.year?` ${row.year}`:''}`} onError={imgFallback}  loading="lazy" decoding="async"/>
          {photos.length > 1 && (
            <>
              <button className="lb-arrow prev" onClick={() => setActiveIdx(i => (i - 1 + photos.length) % photos.length)} aria-label="Previous image" type="button">
                <ChevronLeft size={24} />
              </button>
              <button className="lb-arrow next" onClick={() => setActiveIdx(i => (i + 1) % photos.length)} aria-label="Next image" type="button">
                <ChevronRight size={24} />
              </button>
            </>
          )}
        </div>

        {photos.length > 1 && (
          <div className="lightbox-thumbs">
            {photos.map((src, i) => (
              <button
                key={src + i}
                className={`lb-thumb ${i === activeIdx ? 'active' : ''}`}
                onClick={() => setActiveIdx(i)}
                type="button"
                aria-label={`Show photo ${i + 1} of ${photos.length}${i === 0 ? ' (cover)' : ''}`}
                aria-current={i === activeIdx ? 'true' : undefined}
              >
                <img width="164" height="110" src={src} alt="" onError={imgFallback}  loading="lazy" decoding="async"/>
                {i === 0 && <span className="lb-cover-star">★</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
//  Entity Editor Form with integrated photo manager
// ---------------------------------------------------------------------
// Renders one field according to its declared type (text, number, date,
// select, textarea, check, year). Keeps every form in the CRM consistent.
function FieldControl({ f, form, setForm }) {
  const [key, label, type = 'text', opts = {}] = f;
  const set = v => setForm(s => ({ ...s, [key]: v }));
  const val = form[key];

  if (type === 'check') {
    return (
      <label className="crm-check" title={opts.hint}>
        <input type="checkbox" checked={!!val} onChange={e => set(e.target.checked)} /> {label}
        {opts.hint && <small className="field-hint">{opts.hint}</small>}
      </label>
    );
  }
  if (type === 'select' || type === 'year') {
    const options = type === 'year' ? YEARS.map(String) : opts.options || [];
    const current = val == null || val === '' ? '' : String(val);
    return (
      <label>
        {label}{opts.required && <i className="req-star">*</i>}
        <select value={current} onChange={e => set(type === 'year' ? (e.target.value ? Number(e.target.value) : null) : e.target.value)}>
          <option value="">Select…</option>
          {current && !options.includes(current) && <option value={current}>{pretty(current)}</option>}
          {options.map(o => <option key={o} value={o}>{type === 'select' && ['status', 'priority', 'source', 'fuel', 'body'].includes(key) ? pretty(o) : o}</option>)}
        </select>
        {opts.hint && <small className="field-hint">{opts.hint}</small>}
      </label>
    );
  }
  if (type === 'textarea') {
    return (
      <label className="span2">
        {label}
        <textarea rows={opts.rows || 3} value={val ?? ''} placeholder={opts.placeholder} onChange={e => set(e.target.value)} />
      </label>
    );
  }
  if (type === 'number') {
    return (
      <label>
        {label}{opts.required && <i className="req-star">*</i>}
        <input type="number" value={val ?? ''} min={opts.min} max={opts.max} step={opts.step ?? 'any'} placeholder={opts.placeholder} required={opts.required}
          onChange={e => set(e.target.value === '' ? null : Number(e.target.value))} />
        {opts.hint && <small className="field-hint">{opts.hint}</small>}
      </label>
    );
  }
  return (
    <label>
      {label}{opts.required && <i className="req-star">*</i>}
      <input type={type} value={val ?? ''} placeholder={opts.placeholder} required={opts.required} onChange={e => set(e.target.value)} />
      {opts.hint && <small className="field-hint">{opts.hint}</small>}
    </label>
  );
}

function Editor({ entity, data, onClose, onSave, onDelete, onDuplicate }) {
  const cfg = configs[entity];
  const [form, setForm] = useState({ ...data });
  const isVehicle = entity === 'vehicles' || entity === 'listings';
  const [photos, setPhotos] = useState(() => extractPhotos(data));
  const quickPhotoRef = useRef(null);

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handlePhotoAdd = url => {
    if (!url.trim() || photos.includes(url.trim())) return;
    const updated = [...photos, url.trim()];
    setPhotos(updated);
    setForm(v => ({ ...v, images: updated, image: updated[0] }));
  };

  const handlePresetSelect = id => {
    const p = PHOTO_PRESETS.find(x => x.id === id);
    if (!p) return;
    const combined = [...photos];
    p.photos.forEach(ph => {
      if (!combined.includes(ph)) combined.push(ph);
    });
    setPhotos(combined);
    setForm(v => ({ ...v, images: combined, image: combined[0] }));
  };

  const handleCoverSet = idx => {
    const item = photos[idx];
    const rest = photos.filter((_, i) => i !== idx);
    const updated = [item, ...rest];
    setPhotos(updated);
    setForm(v => ({ ...v, images: updated, image: updated[0] }));
  };

  const handlePhotoRemove = idx => {
    const updated = photos.filter((_, i) => i !== idx);
    setPhotos(updated);
    setForm(v => ({ ...v, images: updated, image: updated[0] || '' }));
  };

  const handleSubmit = e => {
    e.preventDefault();
    const payload = { ...form };
    // Empty optional fields go to the server as null instead of blank strings,
    // keeping the database tidy and filters honest.
    cfg.fields.forEach(([key, , type = 'text', opts = {}]) => {
      if (!opts.required && type !== 'check' && payload[key] === '') payload[key] = null;
    });
    if (isVehicle) {
      payload.images = photos;
      payload.image = photos[0] || form.image || '';
    }
    onSave(payload);
  };

  // Group fields into their declared sections for a calmer, scannable form.
  const sections = [];
  cfg.fields.forEach(f => {
    const name = f[3]?.section || 'Details';
    let sec = sections.find(s => s.name === name);
    if (!sec) { sec = { name, fields: [] }; sections.push(sec); }
    sec.fields.push(f);
  });

  return (
    <div className="crm-modal-bg" onMouseDown={onClose}>
      <form className={`crm-editor ${isVehicle ? 'wide' : ''}`} onMouseDown={e => e.stopPropagation()} onSubmit={handleSubmit}>
        <header>
          <div>
            <small>{data.id ? 'EDIT RECORD' : 'NEW RECORD'}</small>
            <h2>{data.id ? 'Update' : 'Add'} {entity.slice(0, -1)}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close"><X /></button>
        </header>

        {isVehicle && (
          <div className="editor-photo-strip">
            <div className="editor-photo-head">
              <div>
                <b>Vehicle Gallery Photos ({photos.length})</b>
                <small>Select from catalog presets or add custom image paths</small>
              </div>
              <select defaultValue="" onChange={e => { handlePresetSelect(e.target.value); e.target.value = ''; }}>
                <option value="" disabled>+ Add AR7 Stock Photo Set…</option>
                {PHOTO_PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </div>

            <div className="editor-photo-thumbs">
              {photos.map((src, i) => (
                <div key={src + i} className={`editor-thumb ${i === 0 ? 'is-cover' : ''}`}>
                  <img width="164" height="110" src={src} alt="" onError={imgFallback}  loading="lazy" decoding="async"/>
                  {i === 0 ? <span className="badge-cover">Cover</span> : (
                    <button type="button" className="btn-set-cover-mini" onClick={() => handleCoverSet(i)} title="Make cover photo">★</button>
                  )}
                  <button type="button" className="btn-remove-mini" onClick={() => handlePhotoRemove(i)} title="Remove photo">×</button>
                </div>
              ))}
            </div>

            <div className="editor-photo-quick-add">
              <input
                type="text"
                ref={quickPhotoRef}
                placeholder="Add image URL or path (/assets/gallery/...)"
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handlePhotoAdd(e.target.value);
                    e.target.value = '';
                  }
                }}
              />
              <button
                type="button"
                onClick={() => {
                  const el = quickPhotoRef.current;
                  if (el && el.value) {
                    handlePhotoAdd(el.value);
                    el.value = '';
                  }
                }}
              >
                + Add
              </button>
            </div>
          </div>
        )}

        {sections.map(sec => (
          <div className="field-section" key={sec.name}>
            <h4>{sec.name}</h4>
            <div className={'crm-editor-fields' + (sections.length === 1 || ['articles'].includes(entity) ? '' : ' two')}>
              {sec.fields.map(f => <FieldControl key={f[0]} f={f} form={form} setForm={setForm} />)}
            </div>
          </div>
        ))}

        <footer>
          {onDelete && (
            <button type="button" className="crm-del-text" onClick={onDelete}>
              <Trash2 /> Delete
            </button>
          )}
          {onDuplicate && (
            <button type="button" className="crm-dup-text" onClick={onDuplicate} title="Create a copy of this record">
              <Copy /> Duplicate
            </button>
          )}
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="save" type="submit"><Save /> Save record</button>
        </footer>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------------
//  Permissions helper
// ---------------------------------------------------------------------
function hasPerm(perms, role, permission) {
  if (role === 'admin') return true;
  const row = (perms || []).find(p => p.role === role && p.permission === permission);
  return !!row?.allowed;
}

// ---------------------------------------------------------------------
//  Team & Profile Modals
// ---------------------------------------------------------------------
function ProfileModal({ who, token, authUser, profile, perms, notify, onClose, onChanged }) {
  const self = !!who.self;
  const m = who.member || {};
  const manage = profile?.role === 'admin' && (DEMO || (!!authUser?.email_confirmed_at && String(authUser?.email || '').toLowerCase() === 'ceoar7grouplimited@gmail.com'));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const canEditOther = !self && manage;
  if (!self && !canEditOther) return null;

  async function saveDetails(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = { full_name: f.get('full_name'), title: f.get('title'), phone: f.get('phone') };
    setBusy(true);
    setErr('');
    try {
      if (self) {
        await call('/api/team?action=me', token, { method: 'PATCH', body: JSON.stringify(body) });
        if (supabase && !DEMO) await supabase.auth.updateUser({ data: { full_name: body.full_name } });
      } else {
        await call('/api/team?action=member', token, {
          method: 'PATCH',
          body: JSON.stringify({ id: m.id, ...body, role: f.get('role'), active: f.get('active') === 'on' })
        });
      }
      setOk('Details saved');
      notify('Profile updated');
      onChanged && onChanged();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  async function savePassword(e) {
    e.preventDefault();
    if (pw.length < 8) {
      setErr('Password must be at least 8 characters');
      return;
    }
    if (pw !== pw2) {
      setErr('The two passwords do not match');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      if (self) {
        if (!supabase || DEMO) throw new Error('Password changes are not available in offline mode');
        const { error } = await supabase.auth.updateUser({ password: pw });
        if (error) throw error;
      } else {
        await call('/api/team?action=reset-password', token, {
          method: 'POST',
          body: JSON.stringify({ id: m.id, password: pw })
        });
      }
      setPw('');
      setPw2('');
      setOk(self ? 'Your password has been changed' : 'Password reset — pass it to them directly, never by email');
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  const initials = (self ? (profile?.full_name || 'AR7') : (m.full_name || 'AR7')).slice(0, 2).toUpperCase();
  const role = self ? (profile?.role || 'sales') : (m.role || 'sales');

  return (
    <div className="crm-modal-bg" onClick={onClose}>
      <div className="crm-editor crm-profile" onClick={e => e.stopPropagation()}>
        <header>
          <div>
            <small>{self ? 'YOUR PROFILE' : 'TEAM MEMBER'}</small>
            <h2>{self ? 'My profile' : (m.full_name || 'Edit member')}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close"><X /></button>
        </header>
        <div className="crm-profile-id">
          <span>{initials}</span>
          <div>
            <b>{self ? (profile?.full_name || '—') : (m.full_name || '—')}</b>
            <small>{pretty(role)}{!self && m.email ? ' · ' + m.email : ''}</small>
          </div>
        </div>
        {ok && <div className="crm-ok"><Check /> {ok}</div>}
        {err && <div className="crm-error">{err}</div>}
        <form onSubmit={saveDetails} className="crm-profile-form">
          <div className="crm-editor-fields two">
            <label>Full name<input name="full_name" required minLength={2} defaultValue={self ? (profile?.full_name || '') : (m.full_name || '')} /></label>
            <label>Job title<input name="title" placeholder="e.g. Sales manager" defaultValue={self ? (profile?.title || '') : (m.title || '')} /></label>
            <label>Phone<input name="phone" placeholder="+81 90 0000 0000" defaultValue={self ? (profile?.phone || '') : (m.phone || '')} /></label>
            <label>Email<input value={self ? '' : (m.email || '')} disabled title="Email is the login and can only be changed by adding a new account" /></label>
          </div>
          {canEditOther && (
            <div className="crm-editor-fields two">
              <label>Role
                <select name="role" defaultValue={m.role || 'sales'} disabled={m.id === profile.id}>
                  {ROLE_LIST.map(r => <option key={r} value={r}>{pretty(r)}</option>)}
                </select>
              </label>
              <label className="crm-check">
                <input type="checkbox" name="active" defaultChecked={m.active !== false} disabled={m.id === profile.id} /> Account is active
              </label>
            </div>
          )}
          <footer>
            <button type="button" className="crm-ghost" onClick={onClose}>Cancel</button>
            <button className="save" disabled={busy} type="submit">{busy ? 'Saving…' : <><Save /> Save details</>}</button>
          </footer>
        </form>
        <form onSubmit={savePassword} className="crm-profile-form crm-profile-pw">
          <div className="crm-profile-pw-head">
            <KeyRound size={16} />
            <b>{self ? 'Change my password' : 'Reset their password'}</b>
          </div>
          <div className="crm-editor-fields two">
            <label>New password<input type="password" minLength={8} autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} placeholder="At least 8 characters" /></label>
            <label>Confirm password<input type="password" minLength={8} autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} /></label>
          </div>
          <footer><button className="save" disabled={busy} type="submit">{busy ? 'Saving…' : 'Update password'}</button></footer>
        </form>
      </div>
    </div>
  );
}

function TeamView({ token, authUser, profile, perms, setPerms, notify, onEdit }) {
  const [members, setMembers] = useState([]);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [pw, setPw] = useState(null);
  const manage = profile?.role === 'admin' && (DEMO || (!!authUser?.email_confirmed_at && String(authUser?.email || '').toLowerCase() === 'ceoar7grouplimited@gmail.com'));

  async function load() {
    try {
      setMembers(await call('/api/team?action=members', token));
    } catch (e) {
      notify(e.message);
    }
  }

  useEffect(() => {
    if (manage) load();
  }, [manage]);

  async function invite(e) {
    e.preventDefault();
    const f = new FormData(e.target);
    setBusy(true);
    try {
      await call('/api/team?action=invite', token, {
        method: 'POST',
        body: JSON.stringify({
          email: f.get('email'),
          full_name: f.get('full_name'),
          role: f.get('role'),
          password: f.get('password')
        })
      });
      notify('Team member added');
      setAdding(false);
      load();
    } catch (err) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function update(id, patch) {
    try {
      await call('/api/team?action=member', token, { method: 'PATCH', body: JSON.stringify({ id, ...patch }) });
      load();
      notify('Updated');
    } catch (e) {
      notify(e.message);
    }
  }

  async function toggle(role, permission, allowed) {
    try {
      await call('/api/team?action=set-permission', token, { method: 'POST', body: JSON.stringify({ role, permission, allowed }) });
      setPerms(await call('/api/team?action=permissions', token));
    } catch (e) {
      notify(e.message);
    }
  }

  async function resetPw(e) {
    e.preventDefault();
    const f = new FormData(e.target);
    setBusy(true);
    try {
      await call('/api/team?action=reset-password', token, { method: 'POST', body: JSON.stringify({ id: pw.id, password: f.get('password') }) });
      notify('Password updated — give it to them directly, not by email.');
      setPw(null);
    } catch (err) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!manage) {
    return (
      <div className="crm-empty">
        <ShieldAlert />
        <h3>Not available for your role</h3>
        <p>Only the CEO can manage team access and permissions.</p>
      </div>
    );
  }

  return (
    <div className="crm-team">
      <div className="crm-page-head">
        <div><p>Add colleagues, configure permission matrix and manage role access.</p></div>
        <div className="crm-tools"><button className="crm-add" onClick={() => setAdding(true)} type="button"><Plus /> Add member</button></div>
      </div>

      {/* crm-cards-sm: below 820px each member is a labelled card, so the
          Edit / Password / Disable controls are not at the far right of a
          sideways-scrolling table on a phone. */}
      <div className="crm-table-wrap crm-cards-sm">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th /></tr></thead>
          <tbody>
            {members.map(m => (
              <tr key={m.id}>
                <td className="crm-cell-title" data-label="Name">{m.full_name}</td>
                <td data-label="Email">{m.email || '—'}</td>
                <td data-label="Role">
                  <select value={m.role} disabled={m.id === profile.id} onChange={e => update(m.id, { role: e.target.value })}>
                    {ROLE_LIST.map(r => <option key={r} value={r}>{pretty(r)}</option>)}
                  </select>
                </td>
                <td data-label="Status"><em className={'crm-status ' + (m.active ? 'active' : 'inactive')}>{m.active ? 'Active' : 'Disabled'}</em></td>
                <td className="crm-row-actions">
                  <button onClick={() => onEdit(m)} type="button"><UserCog size={14} /> Edit</button>
                  <button onClick={() => setPw(m)} type="button"><KeyRound size={14} /> Password</button>
                  {m.id !== profile.id && (
                    <button className={m.active ? 'crm-del' : ''} onClick={() => update(m.id, { active: !m.active })} type="button">
                      {m.active ? 'Disable' : 'Enable'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="crm-perm-block">
        <h3>What each role can do</h3>
        <p>Tick a box to allow it. Changes apply immediately — no redeploy needed. Administrators always have full access.</p>
        <div className="crm-table-wrap">
          <table className="perm-table">
            <thead>
              <tr>
                <th>Permission</th>
                {ROLE_LIST.map(r => <th key={r}>{pretty(r)}</th>)}
              </tr>
            </thead>
            <tbody>
              {Object.entries(PERM_LABELS).map(([key, label]) => (
                <tr key={key}>
                  <td>{label}</td>
                  {ROLE_LIST.map(r => (
                    <td key={r} className="perm-cell">
                      <input
                        type="checkbox"
                        disabled={r === 'admin'}
                        checked={r === 'admin' ? true : hasPerm(perms, r, key)}
                        onChange={e => toggle(r, key, e.target.checked)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {adding && (
        <div className="crm-modal-bg" onMouseDown={() => setAdding(false)}>
          <form className="crm-editor" onMouseDown={e => e.stopPropagation()} onSubmit={invite}>
            <header><div><small>NEW TEAM MEMBER</small><h2>Add colleague</h2></div><button type="button" onClick={() => setAdding(false)}><X /></button></header>
            <div className="crm-editor-fields">
              <label>Full name<input name="full_name" required /></label>
              <label>Email<input name="email" type="email" required /></label>
              <label>Role<select name="role" defaultValue="sales">{ROLE_LIST.map(r => <option key={r} value={r}>{pretty(r)}</option>)}</select></label>
              <label>Starting password<input name="password" minLength={8} required placeholder="At least 8 characters" /></label>
            </div>
            <p className="crm-hint">Give this password to them directly. They can change it after signing in.</p>
            <footer>
              <button type="button" onClick={() => setAdding(false)}>Cancel</button>
              <button className="save" disabled={busy} type="submit"><Save /> {busy ? 'Adding…' : 'Add member'}</button>
            </footer>
          </form>
        </div>
      )}

      {pw && (
        <div className="crm-modal-bg" onMouseDown={() => setPw(null)}>
          <form className="crm-editor" onMouseDown={e => e.stopPropagation()} onSubmit={resetPw}>
            <header><div><small>RESET PASSWORD</small><h2>{pw.full_name}</h2></div><button type="button" onClick={() => setPw(null)}><X /></button></header>
            <div className="crm-editor-fields"><label>New password<input name="password" minLength={8} required /></label></div>
            <p className="crm-hint">Existing passwords cannot be unscrambled. You can only set a new one.</p>
            <footer>
              <button type="button" onClick={() => setPw(null)}>Cancel</button>
              <button className="save" disabled={busy} type="submit"><Save /> Set password</button>
            </footer>
          </form>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
//  People & payroll
// ---------------------------------------------------------------------
const DEPTS = ['Sales', 'Operations', 'Accounts', 'Logistics', 'Management', 'Support'];
const EMP_TYPES = [['full_time', 'Full time'], ['part_time', 'Part time'], ['contract', 'Contract'], ['intern', 'Intern']];
const EMP_STATUS = [['active', 'Active'], ['on_leave', 'On leave'], ['left', 'Left']];
const monthKey = d => { const x = d ? new Date(d) : new Date(); return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), 1)).toISOString().slice(0, 10); };
const monthName = d => d ? new Date(d).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '—';

function PeopleView({ token, profile, perms, notify }) {
  const { fmt } = useCurrency();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(null);
  const [open, setOpen] = useState(null);
  const [view, setView] = useState('people');
  const [month, setMonth] = useState(monthKey());
  const canView = hasPerm(perms, profile?.role, 'hr.view');
  const manage = hasPerm(perms, profile?.role, 'hr.manage');
  const payMan = hasPerm(perms, profile?.role, 'payroll.manage');
  const payView = hasPerm(perms, profile?.role, 'payroll.view');

  async function load() {
    try {
      setData(await call('/api/hr?action=overview', token));
    } catch (e) {
      notify(e.message);
    }
  }

  useEffect(() => {
    if (canView) load();
  }, [canView]);

  async function saveEmp(e) {
    e.preventDefault();
    const f = new FormData(e.target);
    const b = Object.fromEntries(f);
    setBusy(true);
    try {
      await call('/api/hr?action=save-employee', token, { method: 'POST', body: JSON.stringify({ ...b, id: edit?.id }) });
      notify('Saved');
      setEdit(null);
      load();
    } catch (err) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function prepare() {
    if (!confirm('Prepare payslips for ' + monthName(month) + '?\n\nSalary and commission are filled in from live figures.')) return;
    setBusy(true);
    try {
      const r = await call('/api/hr?action=prepare-payroll', token, { method: 'POST', body: JSON.stringify({ month }) });
      notify(r.message || `${r.created} payslip(s) prepared`);
      load();
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(id, status) {
    const ref = status === 'paid' ? prompt('Payment reference (optional) — e.g. TT number') : null;
    if (status === 'paid' && ref === null) return;
    try {
      await call('/api/hr?action=set-payslip-status', token, { method: 'POST', body: JSON.stringify({ id, status, reference: ref }) });
      notify('Payslip ' + status);
      load();
    } catch (e) {
      notify(e.message);
    }
  }

  async function savePayslip(e, row) {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      await call('/api/hr?action=save-payslip', token, {
        method: 'POST',
        body: JSON.stringify({
          id: row.id,
          base_salary: f.get('base_salary'),
          commission: f.get('commission'),
          bonus: f.get('bonus'),
          deductions: f.get('deductions'),
          note: f.get('note')
        })
      });
      notify('Payslip updated');
      setOpen(null);
      load();
    } catch (err) {
      notify(err.message);
    }
  }

  if (!canView) {
    return (
      <div className="crm-empty">
        <ShieldAlert />
        <h3>Not available for your role</h3>
        <p>Ask an administrator for the “View staff records” permission.</p>
      </div>
    );
  }

  if (!data) return <div className="crm-empty"><RefreshCw /><h3>Loading…</h3></div>;

  const staff = data.employees || [];
  const slips = (data.payroll || []).filter(p => p.period_month === month);
  const totals = slips.reduce((a, p) => ({ net: a.net + Number(p.net_pay || 0), count: a.count + 1 }), { net: 0, count: 0 });
  const active = staff.filter(s => s.status === 'active');
  const teamRevenue = staff.reduce((a, s) => a + Number(s.performance?.orders_value || 0), 0);
  const teamComm = staff.reduce((a, s) => a + Number(s.performance?.commission_earned || 0), 0);

  return (
    <div className="crm-people">
      <div className="crm-page-head">
        <div><p>Staff records, measured sales performance and monthly payroll.</p></div>
        <div className="crm-tools">
          <div className="crm-seg">
            <button className={view === 'people' ? 'on' : ''} onClick={() => setView('people')} type="button">People</button>
            <button className={view === 'performance' ? 'on' : ''} onClick={() => setView('performance')} type="button">Performance</button>
            {payView && <button className={view === 'payroll' ? 'on' : ''} onClick={() => setView('payroll')} type="button">Payroll</button>}
          </div>
          <button onClick={load} title="Refresh" type="button"><RefreshCw /></button>
          {manage && <button className="crm-add" onClick={() => setEdit({})} type="button"><Plus /> Add person</button>}
        </div>
      </div>

      <div className="crm-kpis compact">
        {[
          [Users, 'Team members', active.length, staff.length - active.length + ' inactive'],
          [DollarSign, 'Payroll this month', fmt(active.reduce((a, s) => a + Number(s.base_salary || 0), 0)), 'Base salaries'],
          [TrendingUp, 'Sales credited', fmt(teamRevenue), 'All time'],
          [Wallet, 'Commission earned', fmt(teamComm), 'On credited sales']
        ].map(([I, l, v, s]) => (
          <article key={l} className="kpi-card">
            <i><I /></i>
            <span>{l}</span>
            <b>{v}</b>
            <small>{s}</small>
          </article>
        ))}
      </div>

      {view === 'people' && (
        <div className="crm-table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Role</th><th>Department</th><th>Type</th><th>Salary / mo</th><th>Comm.</th><th>Status</th><th /></tr></thead>
            <tbody>
              {staff.map(e => (
                <tr key={e.id}>
                  <td><b>{e.full_name}</b>{e.email && <><br /><small className="crm-dim">{e.email}</small></>}</td>
                  <td>{e.job_title || '—'}</td>
                  <td>{e.department}</td>
                  <td>{(EMP_TYPES.find(t => t[0] === e.employment_type) || [])[1] || e.employment_type}</td>
                  <td>{fmt(e.base_salary)}</td>
                  <td>{Number(e.commission_pct || 0)}%</td>
                  <td>
                    <em className={'crm-status ' + (e.status === 'active' ? 'active' : e.status === 'left' ? 'inactive' : 'pending')}>
                      {(EMP_STATUS.find(s => s[0] === e.status) || [])[1] || e.status}
                    </em>
                  </td>
                  <td className="crm-row-actions">{manage && <button onClick={() => setEdit(e)} type="button">Edit</button>}</td>
                </tr>
              ))}
              {!staff.length && <tr><td colSpan={8} className="crm-dim">Nobody added yet. Press “Add person” to start.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {view === 'performance' && (
        <div className="crm-perf">
          {!staff.length && <div className="crm-empty"><TrendingUp /><h3>No staff yet</h3><p>Add people first, then credit orders to them.</p></div>}
          {staff.map(e => {
            const p = e.performance || {};
            const val = Number(p.orders_value || 0);
            const share = teamRevenue ? Math.round(val / teamRevenue * 100) : 0;
            return (
              <article key={e.id} className="perf-card">
                <header>
                  <div>
                    <b>{e.full_name}</b>
                    <small>{e.job_title || e.department}</small>
                  </div>
                  <em>{fmt(val)}</em>
                </header>
                <div className="perf-bar"><u style={{ width: Math.max(2, share) + '%' }} /></div>
                <div className="perf-stats">
                  <span><b>{p.orders_count || 0}</b><small>Orders</small></span>
                  <span><b>{p.orders_completed || 0}</b><small>Completed</small></span>
                  <span><b>{fmt(p.revenue_delivered)}</b><small>Delivered</small></span>
                  <span><b>{fmt(p.commission_earned)}</b><small>Commission</small></span>
                  <span><b>{p.leads_active || 0}</b><small>Live leads</small></span>
                  <span><b>{share}%</b><small>Of team sales</small></span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {view === 'payroll' && payView && (
        <div className="crm-payroll">
          <div className="payroll-bar">
            <label>Month<input type="month" value={month.slice(0, 7)} onChange={e => setMonth(monthKey(e.target.value + '-01'))} /></label>
            <div className="payroll-total"><small>Net payable</small><b>{fmt(totals.net)}</b><em>{totals.count} payslip(s)</em></div>
            {payMan && <button className="crm-add" disabled={busy} onClick={prepare} type="button"><Plus /> Prepare {monthName(month).split(' ')[0]}</button>}
          </div>
          <div className="crm-table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Base</th><th>Commission</th><th>Bonus</th><th>Deductions</th><th>Net pay</th><th>Status</th><th /></tr></thead>
              <tbody>
                {slips.map(p => (
                  <tr key={p.id}>
                    <td><b>{p.full_name}</b><br /><small className="crm-dim">{p.job_title || p.department}</small></td>
                    <td>{fmt(p.base_salary)}</td>
                    <td>{fmt(p.commission)}</td>
                    <td>{fmt(p.bonus)}</td>
                    <td>{Number(p.deductions) ? '−' + fmt(p.deductions) : '—'}</td>
                    <td><b>{fmt(p.net_pay)}</b></td>
                    <td>
                      <em className={'crm-status ' + (p.status === 'paid' ? 'active' : p.status === 'approved' ? 'pending' : '')}>{pretty(p.status)}</em>
                      {p.paid_on && <><br /><small className="crm-dim">{date(p.paid_on)}{p.reference ? ' · ' + p.reference : ''}</small></>}
                    </td>
                    <td className="crm-row-actions">
                      {payMan && p.status !== 'paid' && <button onClick={() => setOpen(p)} type="button">Adjust</button>}
                      {payMan && p.status === 'draft' && <button onClick={() => setStatus(p.id, 'approved')} type="button"><Check size={14} /> Approve</button>}
                      {payMan && p.status === 'approved' && <button onClick={() => setStatus(p.id, 'paid')} type="button"><Wallet size={14} /> Mark paid</button>}
                    </td>
                  </tr>
                ))}
                {!slips.length && <tr><td colSpan={8} className="crm-dim">No payslips for {monthName(month)}.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {edit && (
        <div className="crm-modal-bg" onMouseDown={() => setEdit(null)}>
          <form className="crm-editor wide" onMouseDown={e => e.stopPropagation()} onSubmit={saveEmp}>
            <header>
              <div><small>{edit.id ? 'EDIT PERSON' : 'NEW PERSON'}</small><h2>{edit.full_name || 'Add a team member'}</h2></div>
              <button type="button" onClick={() => setEdit(null)}><X /></button>
            </header>
            <div className="crm-editor-fields two">
              <label>Full name<input name="full_name" defaultValue={edit.full_name || ''} required /></label>
              <label>Job title<input name="job_title" defaultValue={edit.job_title || ''} placeholder="Senior Sales Executive" /></label>
              <label>Email<input name="email" type="email" defaultValue={edit.email || ''} /></label>
              <label>Phone<input name="phone" defaultValue={edit.phone || ''} /></label>
              <label>Department<select name="department" defaultValue={edit.department || 'Sales'}>{DEPTS.map(d => <option key={d}>{d}</option>)}</select></label>
              <label>Employment type<select name="employment_type" defaultValue={edit.employment_type || 'full_time'}>{EMP_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
              <label>Monthly salary (USD)<input name="base_salary" type="number" step="0.01" min="0" defaultValue={edit.base_salary || 0} /></label>
              <label>Commission %<input name="commission_pct" type="number" step="0.1" min="0" max="100" defaultValue={edit.commission_pct || 0} /></label>
              <label>Joined on<input name="joined_on" type="date" defaultValue={(edit.joined_on || '').slice(0, 10)} /></label>
              <label>Status<select name="status" defaultValue={edit.status || 'active'}>{EMP_STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
              <label className="span2">Bank details<input name="bank_details" defaultValue={edit.bank_details || ''} placeholder="Account or IBAN for salary transfer" /></label>
              <label className="span2">Notes<textarea name="notes" rows={2} defaultValue={edit.notes || ''} /></label>
            </div>
            <footer>
              <button type="button" onClick={() => setEdit(null)}>Cancel</button>
              <button className="save" disabled={busy} type="submit"><Save /> {busy ? 'Saving…' : 'Save person'}</button>
            </footer>
          </form>
        </div>
      )}

      {open && (
        <div className="crm-modal-bg" onMouseDown={() => setOpen(null)}>
          <form className="crm-editor" onMouseDown={e => e.stopPropagation()} onSubmit={e => savePayslip(e, open)}>
            <header>
              <div><small>ADJUST PAYSLIP · {monthName(open.period_month)}</small><h2>{open.full_name}</h2></div>
              <button type="button" onClick={() => setOpen(null)}><X /></button>
            </header>
            <div className="crm-editor-fields two">
              <label>Base salary<input name="base_salary" type="number" step="0.01" defaultValue={open.base_salary} /></label>
              <label>Commission<input name="commission" type="number" step="0.01" defaultValue={open.commission} /></label>
              <label>Bonus<input name="bonus" type="number" step="0.01" defaultValue={open.bonus} /></label>
              <label>Deductions<input name="deductions" type="number" step="0.01" min="0" defaultValue={open.deductions} /></label>
              <label className="span2">Note<input name="note" defaultValue={open.note || ''} placeholder="Reason for adjustment" /></label>
            </div>
            <footer>
              <button type="button" onClick={() => setOpen(null)}>Cancel</button>
              <button className="save" type="submit"><Save /> Save payslip</button>
            </footer>
          </form>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
//  Approvals & Settings
// ---------------------------------------------------------------------
function ApprovalsView({ token, profile, perms, notify, onChange }) {
  const [list, setList] = useState([]);
  const [filter, setFilter] = useState('pending');
  const [busy, setBusy] = useState('');
  const decide = hasPerm(perms, profile?.role, 'approvals.decide');

  async function load() {
    try {
      setList(await call('/api/approvals' + (filter ? '?status=' + filter : ''), token));
    } catch (e) {
      notify(e.message);
    }
  }

  useEffect(() => {
    load();
  }, [filter]);

  async function act(id, decision) {
    setBusy(id);
    try {
      await call('/api/approvals?decide=1', token, { method: 'POST', body: JSON.stringify({ id, decision }) });
      notify(decision === 'approved' ? 'Approved and applied' : 'Rejected');
      load();
      onChange && onChange();
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="crm-approvals">
      <div className="crm-page-head">
        <div><p>Sensitive deletion and modification requests awaiting review.</p></div>
        <div className="crm-tools">
          <label className="crm-filter">
            <select value={filter} onChange={e => setFilter(e.target.value)}>
              <option value="pending">Pending</option>
              <option value="applied">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="">All</option>
            </select>
          </label>
          <button onClick={load} type="button"><RefreshCw /></button>
        </div>
      </div>
      {!list.length ? (
        <div className="crm-empty"><Check /><h3>Nothing waiting</h3><p>No {filter || ''} requests.</p></div>
      ) : (
        <div className="crm-approval-list">
          {list.map(a => (
            <article key={a.id} className={'approval ' + a.status}>
              <div className="approval-main">
                <em className={'crm-status ' + statusClass(a.status)}>{pretty(a.status)}</em>
                <b>{pretty(a.kind)} · {a.entity_label || pretty(a.entity_type)}</b>
                <small>Asked by {a.requested_by_name} · {new Date(a.created_at).toLocaleString()}</small>
                {a.reason && <p className="approval-reason">“{a.reason}”</p>}
                {a.decided_by_name && <small className="approval-decided">{pretty(a.status)} by {a.decided_by_name}</small>}
              </div>
              {a.status === 'pending' && decide && (
                <div className="approval-actions">
                  <button className="save" disabled={busy === a.id} onClick={() => act(a.id, 'approved')} type="button"><Check /> Approve</button>
                  <button className="crm-del" disabled={busy === a.id} onClick={() => act(a.id, 'rejected')} type="button"><Ban /> Reject</button>
                </div>
              )}
              {a.status === 'pending' && !decide && <span className="approval-wait"><Clock3 /> Waiting for administrator</span>}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function SettingsView({ token, profile, perms, notify }) {
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const canEdit = hasPerm(perms, profile?.role, 'settings.write');
  // 2026-11-25 (owner: "can you do lead emails with my current email?"): the
  // inbox below is where leads are emailed. This button proves delivery on the
  // spot, with the provider's own answer — no Vercel digging.
  const [mailCheck, setMailCheck] = useState(null);
  const [mailBusy, setMailBusy] = useState(false);

  const [loadError, setLoadError] = useState(null);
  useEffect(() => {
    fetch('/api/settings', { headers: token ? { Authorization: 'Bearer ' + token } : {} })
      .then(r => { if (!r.ok) throw new Error('Could not load settings — please sign in again'); return r.json(); })
      .then(d => { setForm(d); setLoadError(null); })
      .catch(e => { setForm({}); setLoadError(e.message); });
  }, [token]);

  if (!form) return <div className="crm-boot"><RefreshCw /><span>Loading settings…</span></div>;
  {loadError && <p className="crm-hint"><ShieldAlert size={13} /> {loadError}</p>}

  const fields = [
    ['contact_email', 'Contact email', 'The address shown on the website and where enquiries go'],
    ['contact_phone', 'Phone number', 'Shown on the contact page and in the footer'],
    ['contact_address', 'Address', 'Physical office address shown on the website'],
    ['whatsapp_number', 'WhatsApp number', 'The phone number for direct chat (digits and + only)'],
    ['whatsapp_message', 'WhatsApp greeting', 'Pre-filled message when someone taps WhatsApp'],
    ['enquiry_inbox', 'Enquiry inbox', 'Where website lead submissions are delivered'],
    ['default_customer_currency', 'Default customer currency', 'Preselected for new customer accounts, quotes and invoices', 'currency'],
    ['social_profiles', 'Social profile URLs', 'Facebook, Instagram, YouTube… one per line or comma-separated — published as sameAs for search engines']
  ];

  async function sendTestLead() {
    setMailBusy(true);
    setMailCheck(null);
    try {
      const r = await fetch('/api/site-content?leadmail=test', {
        method: 'POST',
        headers: token ? { Authorization: 'Bearer ' + token } : {}
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(out.error || 'The test could not be sent');
      setMailCheck(out);
      notify(out.ok
        ? `Test lead email sent to ${(out.recipients || []).join(', ')}.`
        : (out.hint || 'The provider refused the test email.'));
    } catch (err) {
      setMailCheck({ ok: false, hint: err.message });
      notify(err.message);
    } finally {
      setMailBusy(false);
    }
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await call('/api/settings', token, { method: 'PATCH', body: JSON.stringify(form) });
      notify('Website updated. Changes are visible immediately.');
    } catch (err) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="crm-settings">
      <div className="crm-page-head"><div><p>Contact and operational details shown across the live website.</p></div></div>
      <form className="crm-settings-form" onSubmit={save}>
        <div className="crm-editor-fields">
          {fields.map(([k, label, hint, type]) => (
            <label key={k}>
              {label}
              {type === 'currency' ? (
                <select value={form[k] || 'USD'} disabled={!canEdit} onChange={e => setForm(v => ({ ...v, [k]: e.target.value }))}>
                  {['JPY','USD','EUR','GBP','PKR','AUD','NZD','CAD','AED','SAR','KES'].map(code => <option key={code} value={code}>{code}</option>)}
                </select>
              ) : (
                <input value={form[k] ?? ''} disabled={!canEdit} onChange={e => setForm(v => ({ ...v, [k]: e.target.value }))} />
              )}
              <small>{hint}</small>
            </label>
          ))}
        </div>
        {canEdit ? (
          <div className="crm-leadmail">
            <div>
              <b>Lead emails</b>
              <p>Every website enquiry is saved in the CRM. With an email provider key set, a copy is also emailed to the enquiry inbox above — several addresses are allowed, separated by commas, and if the provider refuses one the others still receive it.</p>
              <p className="crm-hint">Free sender note: until ar7traders.com is verified at Resend, its onboarding sender only delivers to the Resend account’s own address. Verifying the domain (two DNS records), or adding a free Brevo key with a verified sender, makes every address deliver.</p>
              {mailCheck && (
                <p className={mailCheck.ok ? 'crm-hint' : 'crm-alert'} role="status">
                  {mailCheck.ok
                    ? `Delivered to ${(mailCheck.delivered || mailCheck.recipients || []).join(', ')} from ${mailCheck.sender}.`
                    : `Not delivered${mailCheck.code ? ` (${mailCheck.code})` : ''}: ${mailCheck.hint || 'unknown error'}`}
                </p>
              )}
              {mailCheck && !mailCheck.ok && mailCheck.recipients?.length > 0 && (
                <p className="crm-hint">A lead would still be saved; only the email copy failed.</p>
              )}
            </div>
            <button type="button" className="outline-btn" disabled={mailBusy} onClick={sendTestLead}>
              {mailBusy ? 'Sending test…' : 'Send test lead email'}
            </button>
          </div>
        ) : null}
        {canEdit ? (
          <footer><button className="save" disabled={busy} type="submit"><Save /> {busy ? 'Saving…' : 'Save changes'}</button></footer>
        ) : (
          <p className="crm-hint"><ShieldAlert size={13} /> Your role cannot edit these settings.</p>
        )}
      </form>
      <RateManager token={token} canEdit={canEdit} notify={notify} />
    </div>
  );
}

// ---------------------------------------------------------------------
//  Customer Accounts & Ledger
// ---------------------------------------------------------------------
function AccountsList({ customers, onOpen }) {
  const { fmt } = useCurrency();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const searched = customers.filter(c => JSON.stringify(c).toLowerCase().includes(q.toLowerCase()));
  const list = filter === 'all' ? searched : searched.filter(c => statusClass(c.status) === filter);
  // Default the accumulator to 0. Three of the KPIs below call sum() with a
  // single argument, and reduce(fn, undefined) starts the accumulator at
  // undefined — so "Vehicles delivered" and "Portal access" rendered NaN and
  // "Lifetime revenue" silently collapsed to $0.
  const sum = (f, init = 0) => searched.reduce((a, c) => a + (f(c) || 0), init);
  const statuses = [...new Set(customers.map(c => statusClass(c.status)).filter(Boolean))];

  return (
    <div className="crm-accounts">
      <div className="crm-page-head">
        <div><p>Customer ledger balances, portal accounts and order payments.</p></div>
        <div className="crm-tools"><label><Search /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search customers…" /></label></div>
      </div>

      <div className="acc-kpis">
        <article><span>Customers</span><b>{searched.length}</b><small>{statuses.filter(s => s !== 'vip').length ? ' incl. ' + statuses.filter(s => !['vip', 'active'].includes(s)).map(pretty).join(', ') : 'all active'}</small></article>
        <article className="gold"><span>Lifetime revenue</span><b>{fmt(sum(c => Number(c.total_spend)))}</b><small>Across all accounts</small></article>
        <article><span>Vehicles delivered</span><b>{sum(c => Number(c.vehicles_bought))}</b><small>Bought through AR7</small></article>
        <article><span>Portal access</span><b>{sum(c => (c.portal_enabled ? 1 : 0))}<i>/ {searched.length}</i></b><small>Customer logins enabled</small></article>
      </div>

      <div className="crm-chips">
        <button className={'crm-chip ' + (filter === 'all' ? 'active' : '')} onClick={() => setFilter('all')} type="button">All <em>{searched.length}</em></button>
        {statuses.map(s => (
          <button key={s} className={'crm-chip ' + (filter === s ? 'active' : '')} onClick={() => setFilter(s)} type="button">{pretty(s)} <em>{searched.filter(c => statusClass(c.status) === s).length}</em></button>
        ))}
      </div>

      {!list.length ? (
        <div className="crm-empty"><UserRound /><h3>No customers found</h3><p>Add customers in the Customers tab or clear the filters.</p></div>
      ) : (
        <div className="crm-account-grid">
          {list.map(c => (
            <article key={c.id} className="acc-card" role="button" tabIndex={0} aria-label="Open this record" onClick={() => onOpen(c.id)} onKeyDown={KEY_ACTIVATE(() => onOpen(c.id))}>
              <div className="acc-top">
                <span className="acc-avatar">{(c.name || '?').slice(0, 2).toUpperCase()}</span>
                <em className={'crm-status ' + statusClass(c.status)}>{pretty(c.status || 'Active')}</em>
              </div>
              <h3>{c.name}</h3>
              <p className="acc-contact">{c.email || 'No email'}{c.phone ? <span> · {c.phone}</span> : null}</p>
              <dl>
                <div><dt>Country</dt><dd>{c.country || '—'}</dd></div>
                <div><dt>Portal</dt><dd className={c.portal_enabled ? 'ok' : ''}>{c.portal_enabled ? 'Active' : 'Not set up'}</dd></div>
                <div><dt>Lifetime spend</dt><dd className="spend">{fmt(c.total_spend)}</dd></div>
                <div><dt>Vehicles</dt><dd>{c.vehicles_bought ?? 0}</dd></div>
              </dl>
              <button type="button">Open account <ChevronRight /></button>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function CustomerAccount({ token, profile, perms, customerId, onBack, notify, listings }) {
  const { fmt } = useCurrency();
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState(null);

  const canOrder = hasPerm(perms, profile?.role, 'orders.write');
  const canPay = hasPerm(perms, profile?.role, 'payments.write');
  const canLoginAs = hasPerm(perms, profile?.role, 'customer.login_as');
  const canCust = hasPerm(perms, profile?.role, 'customers.write');

  async function load() {
    try {
      setD(await call('/api/customer-admin?action=dashboard&id=' + customerId, token));
    } catch (e) {
      notify(e.message);
    }
  }

  useEffect(() => {
    load();
  }, [customerId]);

  async function post(action, body, method = 'POST') {
    setBusy(true);
    try {
      const r = await call('/api/customer-admin?action=' + action, token, { method, body: JSON.stringify(body) });
      await load();
      setModal(null);
      return r;
    } catch (e) {
      notify(e.message);
      throw e;
    } finally {
      setBusy(false);
    }
  }

  async function loginAs() {
    try {
      const r = await post('login-as', { customer_id: customerId });
      if (r.url) {
        window.open(r.url, '_blank', 'noopener');
        notify('Opened their account in a new tab.');
      } else notify('Could not create the link.');
    } catch { }
  }

  if (!d) return <div className="crm-boot"><RefreshCw /><span>Loading account…</span></div>;

  const { customer, orders, payments, allocations, totals, login } = d;
  const unapplied = payments.filter(p => Number(p.unapplied) > 0);

  return (
    <div className="crm-customer">
      <button className="back-btn" onClick={onBack} type="button"><ArrowLeft size={15} /> All customers</button>
      <div className="cust-head">
        <div>
          <span className="acc-avatar big">{(customer.name || '?').slice(0, 2).toUpperCase()}</span>
          <div>
            <h2>{customer.name}</h2>
            <p>{customer.email || 'No email'} · {customer.country || '—'}</p>
          </div>
        </div>
        <div className="cust-head-actions">
          {canOrder && <button className="crm-add" onClick={() => setModal({ t: 'order' })} type="button"><Plus /> Add order</button>}
          {canOrder && <button onClick={() => setModal({ t: 'import' })} type="button"><Globe size={15} /> Import from website</button>}
          {canPay && <button onClick={() => setModal({ t: 'payment' })} type="button"><Wallet size={15} /> Record payment</button>}
        </div>
      </div>

      <div className="cust-kpis">
        {[
          ['Ordered', totals.ordered],
          ['Received', totals.received],
          ['Unapplied funds', totals.unapplied],
          ['Balance due', totals.due]
        ].map(([l, v]) => (
          <article key={l} className={l === 'Unapplied funds' && v > 0 ? 'highlight' : ''}>
            <span>{l}</span>
            <b>{fmt(v)}</b>
          </article>
        ))}
      </div>

      <section className="cust-panel">
        <h3>Website customer portal access</h3>
        {login ? (
          <div className="login-box">
            <div><small>LOGIN ID (EMAIL)</small><b>{login.email}</b></div>
            <div><small>LAST SIGNED IN</small><b>{login.last_sign_in_at ? new Date(login.last_sign_in_at).toLocaleString() : 'Never'}</b></div>
            <div className="login-actions">
              {canLoginAs && <button onClick={loginAs} type="button"><LogIn size={14} /> Open portal</button>}
              {canCust && <button onClick={() => setModal({ t: 'setpw' })} type="button"><KeyRound size={14} /> Set new password</button>}
              {canCust && (
                <button onClick={() => post('send-reset', { customer_id: customerId }).then(() => notify('Reset email sent to ' + login.email)).catch(() => {})} type="button">
                  <Send size={14} /> Email reset link
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="login-box empty">
            <p>No website login created yet.</p>
            {canCust && <button className="crm-add" onClick={() => setModal({ t: 'portal' })} type="button"><Plus /> Create portal access</button>}
          </div>
        )}
      </section>

      <section className="cust-panel">
        <h3>Vehicle Orders</h3>
        {!orders.length ? <p className="muted">No orders yet.</p> : (
          <div className="crm-table-wrap crm-cards-sm">
            <table>
              <thead><tr><th>Order</th><th>Vehicle</th><th>Source</th><th>Amount</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead>
              <tbody>
                {orders.map(o => (
                  <tr key={o.id}>
                    <td data-label="Order">{o.order_no}</td>
                    <td className="crm-cell-title" data-label="Vehicle">{o.vehicle}</td>
                    <td data-label="Source"><em className="crm-status">{o.source === 'website' ? 'Website' : 'Manual'}</em></td>
                    <td data-label="Amount">{fmt(o.amount)}<CurrencyBadge record={o} /></td>
                    <td data-label="Paid">{fmt(o.paid)}</td>
                    <td data-label="Balance" className={Number(o.balance_due) > 0 ? 'due' : 'clear'}>{fmt(o.balance_due)}</td>
                    <td data-label="Status"><em className={'crm-status ' + statusClass(o.status)}>{pretty(o.status)}</em></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="cust-panel">
        <h3>Payments received & allocation</h3>
        {!payments.length ? <p className="muted">No payments recorded.</p> : (
          <div className="ledger-list">
            {payments.map(p => (
              <article key={p.id}>
                <div className="ledger-main">
                  <b>{fmt(p.amount)} <small>{p.method}{p.tt_number ? ' · ' + p.tt_number : ''}</small><CurrencyBadge record={p} /></b>
                  <small>{date(p.received_at)}{p.bank ? ' · ' + p.bank : ''}</small>
                  <div className="ledger-split">
                    <span>Applied {fmt(p.applied)}</span>
                    <span className={Number(p.unapplied) > 0 ? 'unapplied' : ''}>Unapplied {fmt(p.unapplied)}</span>
                  </div>
                  {allocations.filter(a => a.payment_id === p.id).map(a => {
                    const ord = orders.find(o => o.id === a.order_id);
                    return (
                      <div className="alloc-row" key={a.id}>
                        <span><Link2 size={12} /> {fmt(a.amount)} → {ord ? ord.order_no + ' · ' + ord.vehicle : 'order'}</span>
                        {canPay && <button className="crm-del" title="Return to unapplied funds" onClick={() => post('unallocate&id=' + a.id, {}, 'DELETE')} type="button"><X size={12} /></button>}
                      </div>
                    );
                  })}
                </div>
                {canPay && Number(p.unapplied) > 0 && orders.some(o => Number(o.balance_due) > 0) && (
                  <button className="save" onClick={() => setModal({ t: 'apply', payment: p })} type="button">Apply funds</button>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {modal && (
        <CustomerModal
          modal={modal}
          customer={customer}
          orders={orders}
          listings={listings}
          unapplied={unapplied}
          busy={busy}
          onClose={() => setModal(null)}
          post={post}
          notify={notify}
        />
      )}
    </div>
  );
}

function CustomerModal({ modal, customer, orders, listings, busy, onClose, post, notify }) {
  const { fmt } = useCurrency();
  const t = modal.t;
  const wrap = (title, sub, body, submit) => (
    <div className="crm-modal-bg" onMouseDown={onClose}>
      <form className="crm-editor" onMouseDown={e => e.stopPropagation()} onSubmit={submit}>
        <header><div><small>{sub}</small><h2>{title}</h2></div><button type="button" onClick={onClose}><X /></button></header>
        {body}
        <footer><button type="button" onClick={onClose}>Cancel</button><button className="save" disabled={busy} type="submit"><Save /> {busy ? 'Saving…' : 'Save'}</button></footer>
      </form>
    </div>
  );

  if (t === 'order') return wrap('Add order', 'NEW ORDER',
    <div className="crm-editor-fields">
      <label>Vehicle<input name="vehicle" required placeholder="e.g. 2022 Toyota Land Cruiser ZX" /></label>
      <CurrencyAmount name="amount" label="Amount" />
      <label>Stock no. (optional)<input name="stock_no" /></label>
      <label>Status<select name="status" defaultValue="pending">{['pending', 'confirmed', 'paid', 'shipped', 'delivered'].map(s => <option key={s} value={s}>{pretty(s)}</option>)}</select></label>
      <label>Notes<input name="notes" /></label>
    </div>,
    e => {
      e.preventDefault();
      const f = new FormData(e.target);
      const amt = readCurrencyAmount(Object.fromEntries(f.entries()));
      post('order', { customer_id: customer.id, vehicle: f.get('vehicle'), amount: amt.amount, currency: amt.currency, amount_original: amt.amount_original, fx_rate: amt.fx_rate, stock_no: f.get('stock_no'), status: f.get('status'), notes: f.get('notes') })
        .then(() => notify('Order added')).catch(() => {});
    });

  if (t === 'import') return wrap('Import from website', 'PICK A SHOWROOM CAR',
    <div className="crm-editor-fields">
      <label>Website car
        <select name="listing_id" required defaultValue="">
          <option value="" disabled>Choose a car…</option>
          {listings.map(l => (
            <option key={l.id} value={l.id}>
              {[l.year, l.make, l.model].filter(Boolean).join(' ')} — {l.price} ({l.stock_no})
            </option>
          ))}
        </select>
      </label>
    </div>,
    e => {
      e.preventDefault();
      const f = new FormData(e.target);
      post('import-listing', { customer_id: customer.id, listing_id: f.get('listing_id') })
        .then(() => notify('Car imported into an order')).catch(() => {});
    });

  if (t === 'payment') return wrap('Record payment', 'FUNDS RECEIVED',
    <div className="crm-editor-fields">
      <CurrencyAmount name="amount" label="Amount received" />
      <label>Method<select name="method" defaultValue="TT">{['TT', 'Cash', 'Card', 'Cheque', 'Other'].map(m => <option key={m}>{m}</option>)}</select></label>
      <label>TT / reference number<input name="tt_number" placeholder="e.g. TT-40219" /></label>
      <label>Bank<input name="bank" /></label>
      <label>Date received<input name="received_at" type="date" defaultValue={new Date().toISOString().slice(0, 10)} /></label>
      <label>Note<input name="note" /></label>
    </div>,
    e => {
      e.preventDefault();
      const f = new FormData(e.target);
      const amt = readCurrencyAmount(Object.fromEntries(f.entries()));
      post('payment', { customer_id: customer.id, amount: amt.amount, currency: amt.currency, amount_original: amt.amount_original, fx_rate: amt.fx_rate, method: f.get('method'), tt_number: f.get('tt_number'), bank: f.get('bank'), received_at: f.get('received_at'), note: f.get('note') })
        .then(() => notify('Payment recorded as unapplied funds')).catch(() => {});
    });

  if (t === 'apply') {
    const p = modal.payment, openOrders = orders.filter(o => Number(o.balance_due) > 0);
    return wrap('Apply funds', 'UNAPPLIED ' + fmt(p.unapplied),
      <div className="crm-editor-fields">
        <label>Apply to order
          <select name="order_id" required defaultValue="">
            <option value="" disabled>Choose an order…</option>
            {openOrders.map(o => <option key={o.id} value={o.id}>{o.order_no} · {o.vehicle} — due {fmt(o.balance_due)}</option>)}
          </select>
        </label>
        <label>Amount (base USD)<input name="amount" type="number" min="1" step="1" max={p.unapplied} defaultValue={Math.min(Number(p.unapplied), Number(openOrders[0]?.balance_due || p.unapplied))} required /></label>
      </div>,
      e => {
        e.preventDefault();
        const f = new FormData(e.target);
        post('allocate', { payment_id: p.id, order_id: f.get('order_id'), amount: f.get('amount') })
          .then(() => notify('Funds applied')).catch(() => {});
      });
  }

  if (t === 'portal') return wrap('Create website login', 'CUSTOMER PORTAL',
    <div className="crm-editor-fields">
      <label>Email (their login ID)<input name="email" type="email" required defaultValue={customer.email || ''} /></label>
      <label>Starting password<input name="password" minLength={8} required placeholder="At least 8 characters" /></label>
    </div>,
    e => {
      e.preventDefault();
      const f = new FormData(e.target);
      post('create-portal', { customer_id: customer.id, email: f.get('email'), password: f.get('password') })
        .then(() => notify('Website login created')).catch(() => {});
    });

  if (t === 'setpw') return wrap('Set new password', 'CUSTOMER LOGIN',
    <div className="crm-editor-fields">
      <label>New password<input name="password" minLength={8} required /></label>
    </div>,
    e => {
      e.preventDefault();
      const f = new FormData(e.target);
      post('set-customer-password', { customer_id: customer.id, password: f.get('password') })
        .then(() => notify('Password changed')).catch(() => {});
    });

  return null;
}

/* ── Site guardian ───────────────────────────────────────────────────────────
   The CRM reads the last repository-based health run. Campaign publishing is
   intentionally centralised in the staff-only SEO desk; this panel links there
   rather than maintaining a second promotion control. */
/* ── Price offers ────────────────────────────────────────────────────────────
   Each editor row targets one identified car or machine. The same validator
   protects the settings API and the CRM; the preview uses the same rounded
   arithmetic as the public cards. Publishing needs settings.write. Campaign
   banners are deliberately handed to the staff-only SEO desk instead. */

function OffersView({token, profile, perms, notify, rows, onOpenSeo}) {
  const canPublish = hasPerm(perms, profile?.role, 'settings.write');
  const [live, setLive] = useState(EMPTY_STOCK_DISCOUNTS);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('all');
  const [selectedKey, setSelectedKey] = useState('');
  const [percent, setPercent] = useState('');
  const [until, setUntil] = useState('');
  const [label, setLabel] = useState('');

  const stockRows = useMemo(() => buildDiscountStockRows(rows, siteSeed), [rows]);

  const stockByKey = useMemo(() => new Map(stockRows.map(row => [row.key, row])), [stockRows]);
  const selectedStock = stockByKey.get(selectedKey) || null;
  const listPrice = selectedStock?.price || 0;
  const preview = priceWithOffer(listPrice, Number(percent) || 0);

  const load = async () => {
    setLoading(true);
    try {
      const all = await call('/api/settings', token);
      setLive(parseStockDiscounts(all?.stock_discounts));
    } catch (e) { notify(e.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-line react-hooks/exhaustive-deps */ }, []);
  useEffect(() => {
    if (!selectedKey && stockRows.length) setSelectedKey(stockRows[0].key);
  }, [selectedKey, stockRows]);
  useEffect(() => {
    if (!selectedKey) return;
    const existing = live.items?.[selectedKey];
    setPercent(existing ? String(existing.percent) : '');
    setUntil(existing?.until || '');
    setLabel(existing?.label || '');
  }, [selectedKey, live]);

  const saveAll = async next => {
    const checked = validateStockDiscounts(next);
    if (!checked.ok) { notify(checked.error); return false; }
    setBusy(true);
    try {
      await call('/api/settings', token, {method: 'PATCH', body: JSON.stringify({stock_discounts: JSON.stringify(checked.value)})});
      setLive(checked.value);
      updateSettingsCache({stock_discounts: JSON.stringify(checked.value)});
      notify('Stock discounts published. Updated prices appear on the public site immediately.');
      return true;
    } catch (e) { notify(e.message); return false; }
    finally { setBusy(false); }
  };

  const saveSelected = async () => {
    if (!selectedStock) { notify('Choose a stock item first.'); return; }
    const amount = Number(percent);
    if (!Number.isInteger(amount) || amount < STOCK_DISCOUNT_MIN_PERCENT || amount > STOCK_DISCOUNT_MAX_PERCENT) {
      notify(`Enter a whole-number discount from ${STOCK_DISCOUNT_MIN_PERCENT}% to ${STOCK_DISCOUNT_MAX_PERCENT}%.`);
      return;
    }
    const next = {...live.items, [selectedKey]: {
      kind: selectedStock.kind, ref: selectedStock.ref, percent: amount,
      until: until || null, label: label.trim() || null,
      publishedAt: new Date().toISOString(), publishedBy: profile?.full_name || profile?.email || 'CRM'
    }};
    await saveAll({version: STOCK_DISCOUNT_VERSION, items: next});
  };

  const removeDiscount = async key => {
    const next = {...live.items};
    delete next[key];
    await saveAll({version: STOCK_DISCOUNT_VERSION, items: next});
  };

  const query = search.trim().toLowerCase();
  const matches = stockRows.filter(row => (kind === 'all' || row.kind === kind) &&
    (!query || `${row.name} ${row.ref} ${row.category} ${row.detail}`.toLowerCase().includes(query)));
  const current = Object.entries(live.items || {}).map(([key, discount]) => ({
    key, discount, stock: stockByKey.get(key) || {key, kind: discount.kind, ref: discount.ref, name: discount.ref,
      category: discount.kind === 'machine' ? 'Machinery' : 'Vehicle', price: 0, detail: 'No longer in current stock'}
  })).sort((a, b) => a.stock.kind.localeCompare(b.stock.kind) || a.stock.name.localeCompare(b.stock.name));
  const appliedCount = current.filter(({discount}) => stockDiscountFor({version: 1, items: {[`${discount.kind}:${discount.ref}`]: discount}}, discount.kind, discount.ref)).length;

  if (loading) return <div className="crm-boot"><RefreshCw /><span>Reading per-stock discounts…</span></div>;

  return (
    <div className="stock-discount-view">
      <div className="crm-page-head">
        <div>
          <h2>Price offers</h2>
          <p>Publish a discount against one identified vehicle or machine. The public card keeps its list price visible beside the reduced FOB price; discounts never apply to unrelated stock.</p>
        </div>
        <div className="crm-tools">
          <button onClick={load} title="Reload stock discounts" type="button"><RefreshCw /></button>
          <button className="crm-add" onClick={onOpenSeo} type="button"><Newspaper /> Open SEO desk</button>
        </div>
      </div>

      <div className="stock-discount-summary">
        <Sparkles size={18}/>
        <span><b>{appliedCount} live per-stock {appliedCount === 1 ? 'discount' : 'discounts'}</b>
          <small>Dates are inclusive through the end of the displayed day. Campaign banners and publishing are managed separately in the SEO desk.</small></span>
      </div>

      <div className="stock-discount-workbench">
        <section className="stock-discount-picker">
          <div className="stock-discount-section-head"><div><b>Choose a stock item</b><small>{matches.length} matching listings and machines</small></div></div>
          <div className="stock-discount-filters">
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or stock reference" aria-label="Search stock items"/>
            <select value={kind} onChange={e => setKind(e.target.value)} aria-label="Filter stock type"><option value="all">All stock</option><option value="car">Vehicles</option><option value="machine">Machinery</option></select>
          </div>
          <div className="stock-discount-list" role="listbox" aria-label="Stock items">
            {matches.slice(0, 100).map(stock => {
              const existing = live.items?.[stock.key];
              return <button key={stock.key} type="button" role="option" aria-selected={selectedKey === stock.key}
                className={selectedKey === stock.key ? 'selected' : ''} onClick={() => setSelectedKey(stock.key)}>
                <span><b>{stock.name}</b><small>{stock.ref} · {stock.category}</small></span>
                <span className="stock-discount-list-price">{fmt0(stock.price)}{existing && <em>{existing.percent}% off</em>}</span>
              </button>;
            })}
            {!matches.length && <p className="crm-hint">No stock item matches that search.</p>}
            {matches.length > 100 && <small className="crm-hint">Showing the first 100 results. Refine your search to find a specific vehicle.</small>}
          </div>
        </section>

        <section className="stock-discount-editor">
          <div className="stock-discount-section-head"><div><b>Discount details</b><small>Only the selected stock reference will change.</small></div></div>
          {selectedStock ? <>
            <div className="stock-discount-selected"><span>{selectedStock.kind === 'machine' ? 'MACHINERY' : 'VEHICLE'} · {selectedStock.ref}</span><b>{selectedStock.name}</b><small>List price {fmt0(listPrice)} FOB{selectedStock.detail ? ` · ${selectedStock.detail}` : ''}</small></div>
            <label><span>Discount percentage</span><div className="stock-discount-percent"><input type="range" min={STOCK_DISCOUNT_MIN_PERCENT} max={STOCK_DISCOUNT_MAX_PERCENT} value={Number(percent) || STOCK_DISCOUNT_MIN_PERCENT} onChange={e => setPercent(e.target.value)} aria-label="Discount percentage"/><input type="number" min={STOCK_DISCOUNT_MIN_PERCENT} max={STOCK_DISCOUNT_MAX_PERCENT} value={percent} onChange={e => setPercent(e.target.value)} placeholder="—" aria-label="Discount percentage number"/><b>%</b></div></label>
            <label><span>End date (optional)</span><input type="date" value={until} onChange={e => setUntil(e.target.value)}/></label>
            <label><span>Label (optional)</span><input value={label} onChange={e => setLabel(e.target.value)} maxLength={40} placeholder="Seasonal saving"/></label>
            <div className="stock-discount-preview"><span>Buyer price</span><s>{fmt0(listPrice)}</s><b>{fmt0(preview.now)}</b>{preview.hasOffer && <em>{preview.percent}% off · save {fmt0(preview.saving)}</em>}{until && <small>Expires {formatDate(until)} (inclusive).</small>}</div>
            <div className="stock-discount-actions"><button className="crm-add" type="button" onClick={saveSelected} disabled={!canPublish || busy || !percent}>{busy ? <RefreshCw size={14}/> : <Send size={14}/>} {live.items?.[selectedKey] ? 'Update discount' : 'Publish discount'}</button>{live.items?.[selectedKey] && <button className="crm-ghost" type="button" onClick={() => removeDiscount(selectedKey)} disabled={!canPublish || busy}><Trash2 size={14}/> Remove discount</button>}</div>
            {!canPublish && <small className="crm-hint">Your role can review prices but cannot change public website settings.</small>}
          </> : <p className="crm-hint">Select a vehicle or machine from the list to prepare its discount.</p>}
        </section>
      </div>

      <section className="stock-discount-current">
        <div className="stock-discount-section-head"><div><b>Published stock discounts</b><small>{current.length} saved · expired entries remain here until removed or renewed</small></div></div>
        <div className="crm-table-wrap crm-cards-sm"><table className="crm-table"><thead><tr><th>Stock</th><th>Reference</th><th>List (FOB)</th><th>Discount</th><th>Buyer pays</th><th>Ends</th><th></th></tr></thead><tbody>
          {current.map(({key, discount, stock}) => {
            const price = priceWithOffer(stock.price, discount.percent);
            const liveNow = !!stockDiscountFor({version: 1, items: {[key]: discount}}, discount.kind, discount.ref);
            return <tr key={key}><td className="crm-cell-title" data-label="Stock"><b>{stock.name}</b><br/><small>{stock.category}</small></td><td data-label="Reference">{discount.kind}:{discount.ref}</td><td data-label="List (FOB)">{stock.price ? fmt0(stock.price) : '—'}</td><td data-label="Discount"><em className={'crm-status '+(liveNow ? 'approved' : 'pending')}>{discount.percent}% off{!liveNow ? ' · expired' : ''}</em>{discount.label && <small className="stock-discount-row-label">{discount.label}</small>}</td><td data-label="Buyer pays"><b>{stock.price ? fmt0(price.now) : '—'}</b></td><td data-label="Ends">{discount.until ? formatDate(discount.until) : 'No end date'}</td><td className="crm-row-actions"><button className="crm-ghost" type="button" onClick={() => {setSelectedKey(key);setSearch('');setKind('all');}} aria-label={`Edit discount for ${stock.name}`}>Edit</button><button className="crm-ghost danger" type="button" onClick={() => removeDiscount(key)} disabled={!canPublish || busy} aria-label={`Remove discount for ${stock.name}`}><Trash2 size={13}/></button></td></tr>;
          })}
          {!current.length && <tr><td colSpan="7"><span className="crm-hint">No stock discounts have been published.</span></td></tr>}
        </tbody></table></div>
      </section>

      <section className="stock-discount-promo-handoff"><div><Newspaper/><span><b>Need a campaign banner, metadata or an SEO publishing plan?</b><small>Open the staff-only SEO desk to prepare and publish site promotions. It is not linked from the public site.</small></span></div><button type="button" onClick={onOpenSeo}>Open SEO desk <ArrowRight size={14}/></button></section>
    </div>
  );
}

function GuardianView({ notify, onOpenSeo }) {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    fetch('/guardian-report.json', {cache: 'no-store'})
      .then(response => response.ok ? response.json() : null)
      .then(report => {
        if (!alive) return;
        setReport(report);
        if (!report) setError('No guardian report yet — run `npm run guard` (or the nightly action) to produce one.');
      })
      .catch(() => { if (alive) setError('Guardian report could not be loaded.'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  if (loading) return <div className="crm-boot"><RefreshCw /><span>Loading the guardian report…</span></div>;

  const s = report?.summary;

  return (
    <div className="guardian-view">
      <div className="crm-page-head">
        <div>
          <p>Health, security and SEO checks from the latest real repository run. Campaign publishing lives in the SEO desk so there is one clear hand-off.</p>
        </div>
        <div className="crm-tools">
          <a className="crm-ghost" href="https://github.com/ceoar7group/AR7traders-web/actions/workflows/guardian.yml" target="_blank" rel="noreferrer">
            <Play size={14} /> Run checks now
          </a>
        </div>
      </div>

      {error && <p className="crm-hint"><ShieldAlert size={13} /> {error}</p>}

      {s && (
        <>
          <div className="guardian-summary">
            <span className="guardian-stat pass"><b>{s.pass}</b> passing</span>
            <span className={'guardian-stat ' + (s.warn ? 'warn' : '')}><b>{s.warn}</b> warnings</span>
            <span className={'guardian-stat ' + (s.fail ? 'fail' : '')}><b>{s.fail}</b> failures</span>
            <span className="guardian-when">last run {report.generatedAt ? date(report.generatedAt) : '—'}</span>
          </div>

          {s.fail > 0 && (
            <div className="crm-notice guardian-alert" role="button" tabIndex={0} aria-label="Show the failing checks" onClick={() => notify('Failures are listed below with the exact fix.')} onKeyDown={KEY_ACTIVATE(() => notify('Failures are listed below with the exact fix.'))}>
              <span>{s.fail} check{s.fail === 1 ? '' : 's'} failing — each one below names the file to open.</span>
              <ShieldAlert size={15} />
            </div>
          )}

          {['security', 'health', 'seo'].map(area => {
            const list = (report.checks || []).filter(c => c.area === area);
            if (!list.length) return null;
            return (
              <section className="guardian-block" key={area}>
                <h3>{area === 'seo' ? 'SEO' : area[0].toUpperCase() + area.slice(1)}</h3>
                <div className="guardian-checks">
                  {list.map(c => (
                    <div className={'guardian-check ' + c.status} key={c.area + c.name}>
                      <span className="guardian-dot">{c.status === 'pass' ? <Check size={13} /> : c.status === 'warn' ? <ShieldAlert size={13} /> : <Ban size={13} />}</span>
                      <div>
                        <b>{c.name}</b>
                        <small>{c.detail}</small>
                        {c.fix && c.status !== 'pass' && <code>{c.fix}</code>}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </>
      )}

      <section className="guardian-block">
        <h3>Promotion publishing</h3>
        <p className="crm-hint">Campaign banners are launched from the SEO desk, where the published message and end date sit beside the SEO and guide-publishing tools. Price offers remain item-specific in their own tab.</p>
        <button className="crm-add" type="button" onClick={onOpenSeo}><Newspaper size={14}/> Open SEO desk <ArrowRight size={14}/></button>
      </section>

      <section className="guardian-block">
        <h3>Running the agents</h3>
        <p className="crm-hint">
          These agents run against the repository, not from this browser — a serverless function cannot read the
          code or the build. <b>Run checks now</b> starts the GitHub Action; locally you have:
        </p>
        <div className="guardian-cmds">
          {[
            ['npm run guard', 'health, security, freshness and SEO checks'],
            ['npm test', 'the full test suite (26 suites)'],
            ['npm run seo', 'the 100-point SEO audit'],
            ['npm run promo:plan', 'build this week’s campaigns from real stock'],
            ['npm run machinery:sync -- --url <link>', 'import a machine from a supplier link (photos included)']
          ].map(([cmd, what]) => (
            <div className="guardian-cmd" key={cmd}>
              <button onClick={() => { navigator.clipboard?.writeText(cmd); notify('Command copied'); }} title="Copy this command" type="button"><ClipboardCopy size={13} /></button>
              <code>{cmd}</code>
              <small>{what}</small>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------
//  Machinery Photo Manager — every photo carries a rights basis.
//
//  Why this is not VehiclePhotoManager: that editor saves a list of bare URL
//  strings. A machinery photograph carries the basis it was published under —
//  provenance the desk can audit and replace later — so this editor keeps that
//  basis beside every photo and flags the ones still missing it. 2026-10-07:
//  the basis is a record, not a gate; photographs publish with the machine.
// ---------------------------------------------------------------------
const RIGHTS_LABEL = {
  'supplier-listing': 'Supplier listing photo (published for buyers)',
  'own-photo': 'Our own photograph',
  'supplier-permission': 'Supplier sent it to us to sell from',
  'dropship-authorized': 'Supplier reseller terms cover it'
};
const RIGHTS_HELP =
  'Every photo records where it came from — that is provenance, not a gate. An ' +
  'imported listing photo is filed as a supplier listing photo automatically, so ' +
  'the scraper imports and lists machines exactly as the car importer does. ' +
  'Swap in our own photographs when you have them; a marketplace watermark is ' +
  'flagged for replacement, never a reason to drop the picture.';

/** Accept however the row currently stores its gallery and normalise it. */
/**
 * The machinery review queue: what a person has to look at. Deliberately NOT
 * a status — it is a list of reasons a machine is not finished, and one
 * machine can appear under several.
 */
const MACHINERY_REVIEW_CHIPS = [
  { id: 'no_photos',   label: 'No photos',        why: 'Listed without a photograph — it will not sell from the catalogue page' },
  { id: 'held_photos', label: 'Basis not recorded', why: 'A photograph has no basis recorded — it publishes, but the desk cannot say where it came from' },
  { id: 'no_price',    label: 'No price',         why: 'Cannot be quoted until someone sets a price' },
  { id: 'missing',     label: 'Missing from source', why: 'The supplier no longer lists it — decide whether it is really gone' },
  { id: 're_priced',   label: 'Re-priced',        why: 'The supplier changed the price — check the new figure before it is quoted' },
  { id: 'unknown_type', label: 'Type not set',    why: 'Filed under a type the catalogue does not have, so nobody will find it' }
];

/** Which review reasons apply to this machine. */
function machineryNeedsReview(r) {
  if (!r) return [];
  const out = [];
  const list = Array.isArray(r.images) ? r.images : [];
  const unlabelled = list.filter(p => typeof p === 'object' && !String(p?.rights || '').trim()).length;
  if (!list.length) out.push('no_photos');
  else if (unlabelled) out.push('held_photos');
  if (!(Number(r.price_usd) > 0)) out.push('no_price');
  if (r.source_missing_since) out.push('missing');
  if (r.price_before_usd != null && r.price_changed_at) out.push('re_priced');
  if (!r.type || !(MACHINE_TYPES || []).includes(r.type)) out.push('unknown_type');
  return out;
}

function machineryPhotos(row) {
  const list = Array.isArray(row?.images) ? row.images : [];
  return list
    .map(p => (typeof p === 'string' ? { src: p, rights: '' } : { src: String(p?.src || '').trim(), rights: String(p?.rights || '').trim() }))
    .filter(p => p.src);
}

export function MachineryPhotoManager({ row, onClose, onSave }) {
  const [photos, setPhotos] = useState(() => machineryPhotos(row));
  const [url, setUrl] = useState('');
  const [rights, setRights] = useState(DEFAULT_MACHINE_RIGHTS);

  // 2026-10-07: a photograph is no longer withheld for want of an agreement —
  // it publishes with the listing and its basis is recorded on it. What the
  // desk still flags is a photo with NO basis at all, because provenance is
  // what makes the catalogue auditable.
  const labelled = photos.filter(p => String(p.rights || '').trim());
  const unlabelled = photos.length - labelled.length;

  const add = () => {
    const src = url.trim();
    if (!src || photos.some(p => p.src === src)) return;
    setPhotos([...photos, { src, rights }]);
    setUrl('');
  };
  const drop = i => setPhotos(photos.filter((_, n) => n !== i));
  const setRight = (i, r) => setPhotos(photos.map((p, n) => (n === i ? { ...p, rights: r } : p)));
  const promote = i => {
    if (i === 0) return;
    const next = [...photos];
    const [item] = next.splice(i, 1);
    setPhotos([item, ...next]);
  };

  return (
    <div className="crm-photo-modal" onMouseDown={e => e.stopPropagation()}>
      <header className="photo-modal-head">
        <div>
          <small>MACHINE PHOTOS · BASIS RECORDED</small>
          <h2>{[row?.brand, row?.model].filter(Boolean).join(' ') || row?.ref || 'Machine'}</h2>
          <p className="photo-modal-subtitle">
            {row?.ref ? `Ref ${row.ref} · ` : ''}{photos.length} photo{photos.length === 1 ? '' : 's'}
            {' · '}<b>{labelled.length} with a basis recorded</b>
            {unlabelled > 0 && <em className="crm-status dormant"> · {unlabelled} to label</em>}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close"><X /></button>
      </header>

      <div className="photo-modal-body">
        <section className="photo-add-panel">
          <p className="crm-hint"><ShieldAlert size={13} /> {RIGHTS_HELP}</p>
          <div className="photo-add-row">
            <label className="photo-url-input">
              <Camera size={14} />
              <input
                type="text"
                placeholder="Paste image path or URL (e.g. /assets/machinery/doosan-dx300lc-1.webp)"
                value={url}
                onChange={e => setUrl(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
              />
            </label>
            <select
              value={rights}
              onChange={e => setRights(e.target.value)}
              aria-label="Why we are allowed to use this photo"
              title={RIGHTS_HELP}
            >
              {RIGHTS.map(r => <option key={r} value={r}>{RIGHTS_LABEL[r] || r}</option>)}
            </select>
            <button type="button" className="crm-btn-add-photo" onClick={add} disabled={!url.trim()}>
              <Plus size={14} /> Add photo
            </button>
          </div>
        </section>

        <div className="photo-grid">
          {photos.map((p, i) => {
            const ok = !!String(p.rights || '').trim();
            return (
              <figure key={p.src + i} className={ok ? '' : 'is-unlabelled'}>
                <img src={p.src} alt={`Machine photo ${i + 1}${ok ? '' : ' — no basis recorded yet'}`} width={400} height={300} loading="lazy" decoding="async" />
                <figcaption>
                  <select
                    value={p.rights}
                    onChange={e => setRight(i, e.target.value)}
                    aria-label={`Rights basis for photo ${i + 1}`}
                  >
                    <option value="">No basis recorded yet</option>
                    {RIGHTS.map(r => <option key={r} value={r}>{RIGHTS_LABEL[r] || r}</option>)}
                  </select>
                  <div className="photo-fig-actions">
                    {i > 0 && <button type="button" onClick={() => promote(i)} title="Make this the main photo">Main</button>}
                    <button type="button" className="crm-del" onClick={() => drop(i)} title="Remove this photo"><Trash2 size={12} /></button>
                  </div>
                </figcaption>
                {!ok && <span className="photo-held-flag" title="No basis is recorded for this photo — the website still shows it, but the provenance is missing from the desk">Label me</span>}
              </figure>
            );
          })}
          {!photos.length && (
            <p className="crm-hint">No photos yet. The machine will still be listed — it simply renders without a picture.</p>
          )}
        </div>
      </div>

      <footer className="photo-modal-foot">
        <button type="button" className="crm-ghost-btn" onClick={onClose}>Cancel</button>
        <button type="button" className="crm-btn-add-photo" onClick={() => onSave(photos)}>
          <Check size={14} /> Save {photos.length} photo{photos.length === 1 ? '' : 's'}
          {unlabelled > 0 ? ` (${unlabelled} without a basis)` : ''}
        </button>
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------------
//  Machinery import — paste a supplier link.
//
//  Two steps, and the second is unavailable until the first has run:
//  Preview reads the link and shows the machine; Import writes it. The server
//  enforces the same split (step=preview writes nothing at all), so the
//  button being disabled is a convenience, not the safety mechanism.
//
//  The rights basis is asked for UP FRONT, before any photo exists. Choosing
//  none imports the facts and no pictures, which is the honest outcome —
//  better a machine listed without a photo than one carrying a photograph we
//  have no right to use.
// ---------------------------------------------------------------------
function machineryCandidateKey(machine, index) {
  return String(machine?.source?.url || machine?.source_url || machine?.ref || `${machine?.name || 'machine'}-${index}`);
}

export function MachineryImportPanel({ token, canWrite, canSetDefault = false, notify, onImported, machines = [], storageBlocked = false }) {
  // storageBlocked: the machinery table does not exist (the tab's alert says so).
  // Everything here that reads or writes STORED machines is dead until the
  // migration runs, and offering it would just replay the same failure as a
  // button. The supplier-side previews are not blocked — they touch no row of
  // ours — so an operator can still see the market while the owner migrates.
  const blockedTitle = storageBlocked
    ? 'Machinery storage is missing — run supabase/MIGRATION-2026-10-machinery.sql first'
    : undefined;
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  // 2026-10-07: owner policy — imports carry the supplier-listing basis by
  // default, with no drop-shipping / written-agreement gate. The selector still
  // lets an operator record a different basis for a given source.
  const [rights, setRights] = useState('supplier-listing');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [selectedCandidateKeys, setSelectedCandidateKeys] = useState(() => new Set());
  // Which Made-in-China categories the scraper crawls. 'all' walks every
  // category page in one run, the way the car importer takes the whole seed.
  const [scrapeCat, setScrapeCat] = useState('excavators');
  const [scrapeAll, setScrapeAll] = useState(false);
  const [scrapeSort, setScrapeSort] = useState('price_asc');
  const [scrapeMaxPrice, setScrapeMaxPrice] = useState('');
  // 2026-10-07: how many machines ONE run may pull. Per-run by default (this
  // input, remembered for the operator in localStorage), and — for staff with
  // settings.write — "Make default" writes machinery_scraper_batch so the whole
  // desk and the nightly run agree. The server clamps to MAX_SCRAPER_MACHINES.
  const [batch, setBatch] = useState(() => {
    try {
      const v = Math.floor(Number(localStorage.getItem('ar7.machinery.scraperBatch')));
      return Number.isFinite(v) && v > 0 ? Math.min(SCRAPER_RUN_LIMIT, Math.max(1, v)) : 8;
    } catch { return 8; }
  });
  const editBatch = v => {
    const n = Math.min(SCRAPER_RUN_LIMIT, Math.max(1, Math.floor(Number(v) || 1)));
    setBatch(n);
    try { localStorage.setItem('ar7.machinery.scraperBatch', String(n)); } catch { /* private mode */ }
  };
  // The receipt: what actually happened to every selected machine on confirm.
  const [receipt, setReceipt] = useState(null);
  // Refused candidate keys, so an operator can fix type/brand/model in place
  // and re-confirm instead of re-scraping.
  const [refusedKeys, setRefusedKeys] = useState(() => new Set());
  // Search inside the preview (owner, 2026-12-12): all three scrapers offer
  // search + preview + import, so a 24-candidate run can be narrowed to the
  // machines the operator is actually looking at.
  const [candidateQuery, setCandidateQuery] = useState('');
  // Per-photograph ticks in the preview (owner, 2026-12-13: "the japan car
  // scraper and machinery scraper should have previews of all the pics and
  // select unselect option"). Keyed by candidate key, exactly like the
  // selection, so a tick can never land on another machine. Absent = every
  // photograph the scraper read, which is what an untouched preview imports.
  const [photoKeep, setPhotoKeep] = useState({});
  const [purgeBusy, setPurgeBusy] = useState(false);
  const [visibilityAudit, setVisibilityAudit] = useState(null);
  const [auditBusy, setAuditBusy] = useState(false);
  const inspectStored = async () => {
    setAuditBusy(true); setError('');
    try {
      const out = await call('/api/site-content?machinery=audit', token);
      setVisibilityAudit(out);
    } catch (e) { setError('Inventory audit: ' + e.message); }
    finally { setAuditBusy(false); }
  };

  // A new link invalidates the preview immediately — importing after editing
  // the box would write something the operator never read.
  const editUrl = v => { setUrl(v); setPreview(null); setSelectedCandidateKeys(new Set()); setError(''); };
  const editRights = v => { setRights(v); setPreview(null); setSelectedCandidateKeys(new Set()); setError(''); };

  const runPreview = async () => {
    setBusy(true); setError(''); setPreview(null); setSelectedCandidateKeys(new Set());
    try {
      const out = await machineryImport('preview', { url: url.trim(), rights: rights || null }, token);
      const list = out.machine ? [out.machine] : [];
      setCandidateQuery('');
      setPhotoKeep({});
      setPreview({...out, machines: list, previews: [{warnings: out.warnings || [], review: out.review}], isScraper: false});
      setSelectedCandidateKeys(new Set(list.map((machine, index) => machineryCandidateKey(machine, index))));
      notify(`Previewed ${out.machine?.name || 'that link'} — preview only; nothing has been written`);
    } catch (e) {
      setError(e.message);
    } finally { setBusy(false); }
  };

  const candidateRows = (preview?.machines || (preview?.machine ? [preview.machine] : []))
    .slice(0, SCRAPER_RUN_LIMIT).map((machine, index) => ({machine, index, key: machineryCandidateKey(machine, index)}));
  const visibleCandidates = candidateRows.filter(({ machine }) => {
    const q = candidateQuery.trim().toLowerCase();
    if (!q) return true;
    return [machine.name, machine.brand, machine.model, machine.type, machine.year]
      .filter(Boolean).join(' ').toLowerCase().includes(q);
  });
  /** The photographs still ticked for one candidate (default: all of them). */
  const keptPhotos = (machine, key) => {
    const chosen = photoKeep[key];
    if (Array.isArray(chosen)) return chosen;
    return Array.isArray(machine?.images) ? machine.images : [];
  };
  const togglePhoto = (key, src, machine) => setPhotoKeep(prev => {
    const current = Array.isArray(prev[key]) ? prev[key] : (Array.isArray(machine?.images) ? machine.images : []);
    const next = current.includes(src) ? current.filter(u => u !== src) : [...current, src];
    return { ...prev, [key]: next };
  });
  const selectedMachines = candidateRows
    .filter(candidate => selectedCandidateKeys.has(candidate.key))
    .map(candidate => candidate.machine);
  /** What the confirm sends: the photographs the operator kept. */
  const selectedPayload = candidateRows
    .filter(candidate => selectedCandidateKeys.has(candidate.key))
    .map(candidate => {
      const kept = keptPhotos(candidate.machine, candidate.key);
      const all = Array.isArray(candidate.machine?.images) ? candidate.machine.images : [];
      if (kept.length === all.length) return candidate.machine; // untouched
      return { ...candidate.machine, images: kept };
    });

  /** "If I don't want to list any" — discard the whole preview, write nothing. */
  const cancelPreview = () => {
    setPreview(null);
    setSelectedCandidateKeys(new Set());
    setPhotoKeep({});
    setRefusedKeys(new Set());
    setCandidateQuery('');
    setError('');
    notify('Preview cancelled — nothing was imported.');
  };

  const setAllCandidates = selected => setSelectedCandidateKeys(current => {
    if (!selected) {
      // "Select none" only clears what is on screen, so narrowing the search
      // can never silently drop a tick the operator made elsewhere.
      const next = new Set(current);
      for (const candidate of visibleCandidates) next.delete(candidate.key);
      return next;
    }
    const next = new Set(current);
    for (const candidate of visibleCandidates) next.add(candidate.key);
    return next;
  });
  const toggleCandidate = key => setSelectedCandidateKeys(current => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const runImport = async () => {
    if (!preview) return;
    const list = selectedMachines;
    if (!list.length) { setError('Select at least one candidate before confirming.'); return; }
    const summary = list.slice(0, 6).map(machine => `• ${machine.name || [machine.brand, machine.model].filter(Boolean).join(' ') || 'Machine'}${machine.year ? ` (${machine.year})` : ''}`).join('\n');
    if (!window.confirm(
      `Confirm import of ${list.length} selected machine${list.length === 1 ? '' : 's'}?\n\n${summary}\n\nThis will write the selected records. Confirmed imports are published to the public machinery catalogue immediately, with their photos, exactly as an imported car is. Each photo records the supplier-listing basis; a visibly watermarked copy is flagged for replacement, not dropped.`
    )) return;
    setBusy(true); setError('');
    try {
      if (DEMO) {
        // In demo mode there is no live database: report what a real confirm
        // would have written and ask the parent to reload its local rows.
        const names = list.slice(0, 3).map(m => m.name).join(', ');
        notify(`Imported ${list.length} machine(s) — ${names}${list.length > 3 ? '…' : ''} — published and on the website (offline mode)`);
        setPreview(null); setUrl(''); setRights('supplier-listing'); setSelectedCandidateKeys(new Set());
        onImported && onImported();
        return;
      }
      const out = await machineryImport('confirm', {
        // The photos the operator kept, per machine. An untouched candidate is
        // sent exactly as the scraper returned it.
        machines: selectedPayload,
        rights: preview.confirmWith?.rights || rights || null,
        adapter: preview.confirmWith?.adapter || null,
        source: preview.isScraper ? 'scraper' : 'supplier-link'
      }, token);
      const account = describeImportOutcome(out, list.length);
      setReceipt(account);
      // Only a clean, complete write clears the preview. Anything refused stays
      // on screen with its reason, fixable in place (see the inline editor).
      if (account.everythingWrote) {
        setPreview(null); setUrl(''); setRights('supplier-listing'); setSelectedCandidateKeys(new Set());
        setPhotoKeep({}); setRefusedKeys(new Set());
      } else {
        setRefusedKeys(refusedCandidateKeys(candidateRows, selectedCandidateKeys, account.refused));
      }
      notify(account.everythingWrote
        ? `${account.headline} — published on the website`
        : `${account.headline} — ${account.missed} of ${list.length} selected were NOT written (see the receipt)`);
      onImported && onImported();
    } catch (e) {
      // A 422 refusal is also a receipt: the server lists every refused row and
      // why. Show it as one, not as a bare error string.
      const account = describeImportOutcome(e.body || {}, list.length);
      if (account.lines.length || account.nothingWritten) {
        setReceipt(account);
        setRefusedKeys(refusedCandidateKeys(candidateRows, selectedCandidateKeys, account.refused));
        setError(`${e.message} — nothing was written.`);
      } else {
        setError(e.message);
      }
    } finally { setBusy(false); }
  };

  // A refused candidate is fixable in the desk: correct the type, brand or
  // model the scraper guessed and re-confirm. Re-scraping would just guess the
  // same wrong value again.
  const patchCandidate = (key, field, value) => setPreview(prev => {
    if (!prev) return prev;
    const machinesNext = (prev.machines || []).map((machine, index) =>
      machineryCandidateKey(machine, index) === key ? { ...machine, [field]: value } : machine);
    return { ...prev, machines: machinesNext, machine: machinesNext[0] || prev.machine };
  });

  // Stale + unpublished rows a person may clear. `step=stale` only flags; this
  // is the archive/delete end of that path, and it is explicit per click.
  const staleUnpublished = (machines || []).filter(m =>
    m.published === false && m.source_missing_since &&
    (Date.now() - Date.parse(m.source_missing_since)) > 14 * 86400000);
  const runPurge = async remove => {
    if (!window.confirm(remove
      ? `DELETE ${staleUnpublished.length} unpublished machine(s) whose source has been gone 14+ days? Archived rows and rows missing twice that long are removed permanently. Published machines are never touched.`
      : `Archive ${staleUnpublished.length} unpublished machine(s) whose source has been gone 14+ days? The rows stay in the desk and can be re-published.`)) return;
    setPurgeBusy(true);
    try {
      const out = await call('/api/site-content?machinery=purge-stale', token, {
        method: 'POST', body: JSON.stringify({ olderThanDays: 14, remove })
      });
      notify(remove
        ? `Deleted ${out.deleted?.length || 0} machine(s); kept ${out.kept?.length || 0}`
        : `Archived ${out.archived?.length || 0} machine(s); ${out.kept?.length || 0} were already archived`);
      onImported && onImported();
    } catch (e) { setError('Purge: ' + e.message); }
    finally { setPurgeBusy(false); }
  };

  const deskTotal = (machines || []).filter(m => !m._notInDesk).length;
  const deskPublished = (machines || []).filter(m => !m._notInDesk && m.published !== false).length;

  if (!canWrite) {
    return (
      <p className="crm-hint">
        <ShieldAlert size={13} /> Importing machinery needs the “Edit the public website” permission — ask an administrator.
      </p>
    );
  }

  const m = selectedMachines[0] || preview?.machine;
  const would = preview?.would || {};

  return (
    <div className="crm-import-panel">
      {/* The honest state of the desk, above the import controls: published is
          the default and the only way a machine leaves the public catalogue is
          a person hiding it. */}
      <p className="crm-hint crm-desk-count">
        <Check size={13} /> {deskPublished} of {deskTotal} desk machines are published on the website
        {deskTotal - deskPublished > 0
          ? ` — ${deskTotal - deskPublished} not published (review their stored status and hold reason).`
          : ', and none are hidden.'}
      </p>
      {storageBlocked && (
        <p className="crm-import-blocked" role="status">
          <ShieldAlert size={13} /> Stored machines cannot be read or written until
          supabase/MIGRATION-2026-10-machinery.sql has been run, so the buttons that touch them are
          disabled. A supplier link or scraper preview still works — it reads the supplier, not our database.
        </p>
      )}
      <button type="button" className="crm-add" onClick={inspectStored} disabled={auditBusy || busy || storageBlocked} title={blockedTitle}>
        {auditBusy ? 'Checking stored imports…' : 'Find stored / hidden imports'}
      </button>
      {visibilityAudit && <section className="crm-scraper-result" aria-label="Stored machinery visibility">
        <b>{visibilityAudit.total} stored · {visibilityAudit.imported} imported · {visibilityAudit.published} published · {visibilityAudit.hiddenImported} hidden imports</b>
        <p>This reads the database, not the built-in sample catalogue. A preview alone does not save anything. Review unpublished rows below; archived rows are never restored automatically.</p>
        <button type="button" disabled={auditBusy || !visibilityAudit.hiddenImported || storageBlocked} title={blockedTitle} onClick={async () => {
          if (!window.confirm('Publish all valid Available imported machines currently hidden? Archived, sold, reserved and invalid rows are excluded. Up to 100 records per run.')) return;
          setAuditBusy(true);
          try {
            const out = await call('/api/site-content?machinery=recover-imports', token, {method:'POST',body:JSON.stringify({confirm:true})});
            setVisibilityAudit(out.inventory);
            notify(`Restored ${out.restored.length} imports; ${out.failed.length} failed; ${out.remaining} eligible rows remain.`);
            onImported && onImported();
          } catch (e) {setError('Recovery: '+e.message);}
          finally {setAuditBusy(false);}
        }}>Publish all eligible hidden imports</button>
        <ul>{(visibilityAudit.items || []).filter(r => r.visibility !== 'published').map(r => <li key={r.id}>
          <b>{r.ref} — {r.name}</b> · {r.visibility}
          {r.hold_reason && <span> · Recorded hold: {r.hold_reason}</span>}
          {r.invalid?.length > 0 && <span> · Fix in desk: {r.invalid.join('; ')}</span>}
          {r.visibility === 'unpublished' && r.status !== 'Archived' && !r.invalid?.length && <button type="button" disabled={auditBusy || storageBlocked} title={blockedTitle} onClick={async () => {
            if (!window.confirm(`Publish the existing ${r.ref} listing to the website? This does not create a duplicate.`)) return;
            setAuditBusy(true);
            try {
              await call('/api/site-content?machinery=publish', token, { method: 'POST', body: JSON.stringify({ id: r.id }) });
              notify(`Published existing listing ${r.ref}`);
              await inspectStored();
              onImported && onImported();
            } catch (e) { setError('Publish: ' + e.message); }
            finally { setAuditBusy(false); }
          }}>Publish existing listing</button>}
        </li>)}</ul>
      </section>}
      {staleUnpublished.length > 0 && (
        <div className="crm-scraper-result crm-scraper-stale" data-kind="partial">
          <b><Ban size={13} /> {staleUnpublished.length} unpublished machine(s) have been missing from their source for 14+ days</b>
          <span>They still cost a row and a place in the review queue. step=stale only flags; this is the deliberate end of that path.</span>
          <div>
            <button type="button" onClick={() => runPurge(false)} disabled={purgeBusy || storageBlocked} title={blockedTitle}>Archive them</button>
            <button type="button" onClick={() => runPurge(true)} disabled={purgeBusy || storageBlocked} title={blockedTitle}>Delete archived / 28-day rows</button>
          </div>
        </div>
      )}
      {receipt && (
        <section
          className="crm-scraper-result"
          data-kind={receipt.nothingWritten ? 'none' : receipt.partial ? 'partial' : 'ok'}
          aria-live="polite"
          aria-label="What the last import wrote"
        >
          <b>
            {receipt.nothingWritten ? <Ban size={13} /> : receipt.partial ? <ShieldAlert size={13} /> : <Check size={13} />}
            {' '}{receipt.headline}
            {receipt.selectedCount != null
              ? ` of ${receipt.selectedCount} selected`
              : ''}
          </b>
          <span>
            {receipt.missed === 0
              ? 'Every selected machine was written and is published on the public catalogue.'
              : `${receipt.missed} of the selection did NOT make it. A preview writes nothing at all — only “Confirm import” writes, and each row below carries the reason the server gave.`}
          </span>
          {receipt.lines.length > 0 && (
            <ul>
              {receipt.lines.map((line, i) => (
                <li key={i} data-kind={line.kind}>
                  <b>{line.ref}</b>
                  <span>{line.kind === 'invalid' ? 'refused: ' : line.kind === 'skipped' ? 'skipped: ' : 'failed: '}{line.why}</span>
                </li>
              ))}
            </ul>
          )}
          {receipt.nothingWritten && !receipt.lines.length && (
            <span>Nothing was written and the server gave no per-row reason — check the connection and try the preview again.</span>
          )}
        </section>
      )}
      <div className="crm-import-toggles">
        <button className="crm-import-toggle" type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}>
          <Link2 size={13} /> {open ? 'Hide' : 'Import from a supplier link'}
        </button>
        <label className="crm-import-toggle crm-scraper-batch" title="How many machines this run may pull (1–24)">
          Machines per run
          <input
            type="number" min={1} max={SCRAPER_RUN_LIMIT} step={1} value={batch}
            onChange={e => editBatch(e.target.value)}
            aria-label="Machines per scraper run"
          />
        </label>
        {canSetDefault && (
          <button
            className="crm-import-toggle crm-scraper-default"
            type="button"
            title="Save this as machinery_scraper_batch for the whole desk and the nightly run"
            onClick={async () => {
              setBusy(true);
              try {
                await call('/api/settings', token, { method: 'PATCH', body: JSON.stringify({ machinery_scraper_batch: String(batch) }) });
                updateSettingsCache && updateSettingsCache();
                notify(`Machines per run saved as the desk default (${batch})`);
              } catch (e) { setError('Saving the default: ' + e.message); }
              finally { setBusy(false); }
            }}
            disabled={busy}
          >
            <Check size={13} /> Make default
          </button>
        )}
        <select
          className="crm-import-toggle crm-scraper-cat"
          value={scrapeAll ? 'all' : scrapeCat}
          onChange={e => { setScrapeAll(e.target.value === 'all'); if (e.target.value !== 'all') setScrapeCat(e.target.value); }}
          aria-label="Scraper category"
          title="Which Made-in-China categories the scraper crawls in one run"
        >
          <option value="excavators">Excavators</option>
          <option value="loaders">Loaders</option>
          <option value="trucks">Trucks</option>
          <option value="cranes">Cranes</option>
          <option value="all">All categories</option>
        </select>
        <select
          className="crm-import-toggle crm-scraper-sort"
          value={scrapeSort}
          onChange={e => setScrapeSort(e.target.value)}
          aria-label="Scraper price order"
          title="How scraped machinery candidates are ordered"
        >
          <option value="price_asc">Price: Low → High</option>
          <option value="price_desc">Price: High → Low</option>
          <option value="source">Listing order</option>
        </select>
        <label className="crm-import-toggle crm-scraper-batch crm-scraper-max" title="Optional max supplier price in USD">
          Max $
          <input
            type="number" min={0} step={1000} value={scrapeMaxPrice}
            onChange={e => setScrapeMaxPrice(e.target.value)}
            placeholder="Any"
            aria-label="Max supplier price USD"
          />
        </label>
        <button className="crm-import-toggle crm-scraper-toggle" type="button" onClick={async () => {
          setBusy(true); setError(''); setPreview(null); setSelectedCandidateKeys(new Set()); setPhotoKeep({});
          try {
            const scraperPayload = {
              ...(scrapeAll ? { categories: ['all'], limit: batch } : { category: scrapeCat, limit: batch }),
              sort: scrapeSort,
              ...(scrapeMaxPrice && Number(scrapeMaxPrice) > 0 ? { maxPrice: Math.round(Number(scrapeMaxPrice)) } : {})
            };
            const out = await machineryImport('scraper', scraperPayload, token);
            setReceipt(null); setRefusedKeys(new Set());
            const candidates = Array.isArray(out?.machines) ? out.machines.slice(0, SCRAPER_RUN_LIMIT) : [];
            if (candidates.length) {
              notify(`Scraper found ${candidates.length} machine(s) — review and select candidates`);
              setPreview({
                machine: candidates[0],
                machines: candidates,
                previews: out.previews || [],
                warnings: out.warnings || [],
                skipped: out.skipped || [],
                source: { label: 'Made-in-China scraper' },
                isScraper: true,
                would: { create: candidates.length }
              });
              setSelectedCandidateKeys(new Set(candidates.map((machine, index) => machineryCandidateKey(machine, index))));
              setOpen(true);
            } else {
              const why = out?.existingHidden?.length
                ? ` — ${out.existingHidden.length} imported rows are already stored but unpublished. Use Find stored / hidden imports.`
                : out?.warnings?.length ? ` — ${out.warnings[0]}` : '';
              notify(`Scraper found no new machines this run${why}`);
            }
          } catch (e) {
            setError('Scraper: ' + e.message);
          } finally { setBusy(false); }
        }} disabled={busy}>
          <RefreshCw size={13} /> Run scraper (up to {batch})
        </button>
      </div>

      {open && (
        <div className="crm-import-body">
          <div className="crm-import-row">
            <label className="crm-import-url">
              <Link2 size={14} />
              <input
                type="url"
                value={url}
                onChange={e => editUrl(e.target.value)}
                placeholder="https://supplier.example/product/doosan-dx300lc"
                aria-label="Supplier link"
              />
            </label>
            <select
              value={rights}
              onChange={e => editRights(e.target.value)}
              aria-label="Photo rights basis"
              title="Rights basis for imported photos"
            >
              {RIGHTS.map(r => <option key={r} value={r}>{RIGHTS_LABEL[r] || r}</option>)}
            </select>
            <button type="button" className="crm-btn-add-photo" onClick={runPreview} disabled={busy || !url.trim()}>
              <Search size={13} /> {busy ? 'Reading…' : 'Preview'}
            </button>
          </div>

          <p className="crm-hint">
            <Check size={13} /> Every photo the supplier page publishes is imported with its basis recorded. A marketplace copy that looks watermarked is flagged for replacement in the desk — never dropped, so a run always lists the machine with pictures exactly as the car importer does.
          </p>

          {error && <p className="crm-import-error"><Ban size={13} /> {error}</p>}

          {preview?.isScraper && (
            <section className="crm-scraper-review" aria-label="Scraper candidates">
              <div className="crm-scraper-selection">
                <b>{selectedMachines.length} of {candidateRows.length} selected</b>
                <label className="crm-scraper-search">
                  <Search size={13} />
                  <input
                    value={candidateQuery}
                    onChange={e => setCandidateQuery(e.target.value)}
                    placeholder="Search these candidates…"
                    aria-label="Search the scraped candidates"
                  />
                </label>
                <div>
                  <button type="button" onClick={() => setAllCandidates(true)} disabled={busy || selectedMachines.length === candidateRows.length}>Select all</button>
                  <button type="button" onClick={() => setAllCandidates(false)} disabled={busy || selectedMachines.length === 0}>Select none</button>
                  {/* "If I don't want to list any of them" — one click, nothing written. */}
                  <button type="button" className="crm-scraper-cancel" onClick={cancelPreview} disabled={busy}>
                    <X size={13} /> Cancel preview
                  </button>
                </div>
              </div>
              {candidateQuery.trim() && (
                <p className="crm-hint">{visibleCandidates.length} of {candidateRows.length} candidate(s) match “{candidateQuery.trim()}”.</p>
              )}
              <ul className="crm-scraper-list">
                {visibleCandidates.map(({machine: sm, index: i, key}) => {
                  const previewRow = preview.previews?.[i] || {};
                  const machineSpecs = Array.isArray(sm.specs) ? sm.specs : [];
                  return (
                    <li key={key} className={selectedCandidateKeys.has(key) ? 'selected' : ''}>
                      <label className="crm-scraper-check">
                        <input type="checkbox" checked={selectedCandidateKeys.has(key)} onChange={() => toggleCandidate(key)} disabled={busy} aria-label={`Select ${sm.name || sm.model || 'machine ' + (i + 1)}`} />
                      </label>
                      {sm.images?.length
                        ? <img src={sm.images[0]} alt={`${sm.name || sm.model || 'Machine'} preview photo`} width={88} height={66} loading="lazy" decoding="async" />
                        : <span className="crm-status dormant">No photos</span>}
                      <div className="crm-scraper-copy">
                        <b>{sm.name || [sm.brand, sm.model].filter(Boolean).join(' ') || 'Machine candidate'}</b>
                        <span>{[sm.brand, sm.model, sm.type, sm.year].filter(value => value != null && value !== '').join(' · ') || 'Type and model not identified'}</span>
                        <span>
                          {sm.hours != null ? `${Number(sm.hours).toLocaleString()} h` : 'Hours not found'}
                          {sm.supplierPrice ? ` · supplier $${Number(sm.supplierPrice).toLocaleString('en-US')}` : ' · supplier price not found'}
                          {sm.listPrice ? ` · indicative list $${Number(sm.listPrice).toLocaleString('en-US')}` : ' · no list price'}
                          {` · ${sm.images?.length || 0} usable photo(s)`}
                        </span>
                        {(() => {
                          const allPhotos = Array.isArray(sm.images) ? sm.images : [];
                          if (!allPhotos.length) return null;
                          const kept = keptPhotos(sm, key);
                          return (
                            <>
                              <div
                                className="crm-scraper-photos"
                                role="group"
                                aria-label={`Photographs of ${sm.name || sm.model || 'this machine'} — untick any you do not want imported`}
                              >
                                {allPhotos.slice(0, 12).map(src => {
                                  const on = kept.includes(src);
                                  return (
                                    <button
                                      key={src}
                                      type="button"
                                      className={'crm-scraper-photo' + (on ? ' kept' : ' dropped')}
                                      aria-pressed={on}
                                      title={on ? 'Untick to leave this photograph out' : 'Tick to keep this photograph'}
                                      disabled={busy}
                                      onClick={() => togglePhoto(key, src, sm)}
                                    >
                                      <img src={src} alt="" width={52} height={38} loading="lazy" decoding="async" />
                                      {on && <Check size={11} />}
                                    </button>
                                  );
                                })}
                              </div>
                              <small className="crm-scraper-photo-note">
                                {kept.length} of {allPhotos.length} photograph{allPhotos.length === 1 ? '' : 's'} will be imported
                              </small>
                            </>
                          );
                        })()}
                        <small>Photo basis recorded: {sm.source?.rights || rights || 'supplier-listing'} · a watermarked copy is flagged for replacement, not dropped.</small>
                        {sm.source?.url && <a href={sm.source.url} target="_blank" rel="noopener noreferrer">Open supplier source <ExternalLink size={12}/></a>}
                        {refusedKeys.has(key) && (
                          <div className="crm-scraper-fix" aria-label={`Fix ${sm.name || sm.model || 'this candidate'} and re-confirm`}>
                            <b><ShieldAlert size={12} /> Refused last confirm — correct it here and confirm again, no re-scrape needed</b>
                            <label>Type
                              <select value={sm.type || ''} onChange={e => patchCandidate(key, 'type', e.target.value)} aria-label="Machine type">
                                <option value="">— choose —</option>
                                {MACHINE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                              </select>
                            </label>
                            <label>Brand
                              <input value={sm.brand || ''} onChange={e => patchCandidate(key, 'brand', e.target.value)} aria-label="Brand" />
                            </label>
                            <label>Model
                              <input value={sm.model || ''} onChange={e => patchCandidate(key, 'model', e.target.value)} aria-label="Model" />
                            </label>
                          </div>
                        )}
                        {previewRow.warnings?.length > 0 && <ul className="crm-import-warnings">{previewRow.warnings.map((warning, wi) => <li key={wi}><ShieldAlert size={12}/>{warning}</li>)}</ul>}
                        {machineSpecs.length > 0 && <details><summary>Read {machineSpecs.length} supplier specification{machineSpecs.length === 1 ? '' : 's'}</summary><dl className="crm-import-specs">{machineSpecs.map(([label, value], si) => <div key={si}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></details>}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="crm-hint">
                Preview only: nothing has been written. Review each candidate, tick the photographs to import, select the rows,
                then confirm the write — or Cancel preview and list none of them. A run can return at most {SCRAPER_RUN_LIMIT} candidates.
              </p>
            </section>
          )}

          {preview?.skipped?.length > 0 && (
            <ul className="crm-import-warnings">
              {preview.skipped.slice(0, 6).map((s, i) => (
                <li key={i}><Check size={12} /> Skipped {String(s.url).replace(/^https?:\/\/(www\.)?/, '')} — {s.reason}</li>
              ))}
            </ul>
          )}

          {m && (
            <div className="crm-import-preview">
              <div className="crm-import-head">
                <div>
                  <small>READ FROM {preview.source?.label || 'the link'}</small>
                  <h3>{m.name}</h3>
                  <p>
                    {m.brand} · {m.type} · {machineYearText(m, 'year not stated')}
                    {m.supplierPrice ? ` · $${Number(m.supplierPrice).toLocaleString()} supplier` : ' · no price found'}
                    {m.listPrice ? ` → $${Number(m.listPrice).toLocaleString()} list` : ''}
                  </p>
                </div>
                {m.images?.length
                  ? <img src={m.images[0]} alt="" width={120} height={90} loading="lazy" decoding="async" />
                  : <span className="crm-status dormant">No photos</span>}
              </div>

              {preview.warnings?.length > 0 && (
                <ul className="crm-import-warnings">
                  {preview.warnings.map((w, i) => <li key={i}><ShieldAlert size={12} /> {w}</li>)}
                </ul>
              )}

              {/* The spec list the importer read — long supplier tables scroll
                  inside the card instead of stretching it. */}
              {m.specs?.length > 0 && (
                <dl className="crm-import-specs" aria-label={`Specification read from ${preview.source?.label || 'the supplier link'} (${m.specs.length} rows)`}>
                  {m.specs.map(([k, v], i) => (
                    <div key={i}><dt title={k}>{k}</dt><dd>{v}</dd></div>
                  ))}
                </dl>
              )}

              <p className="crm-import-would">
                {preview.isScraper
                  ? <>Confirming would create <b>{selectedMachines.length} selected machine{selectedMachines.length === 1 ? '' : 's'}</b>.</>
                  : <>Preview says the importer would <b>{would.create ? `create ${would.create} new machine${would.create > 1 ? 's' : ''}` : would.update ? `update ${would.update} existing machine${would.update > 1 ? 's' : ''}` : 'change nothing'}</b>.</>}
                {would.rePrice?.length
                  ? ` Re-pricing: ${would.rePrice.map(r => `$${r.before} → $${r.after}`).join(', ')}.`
                  : ''}
                {' '}Preview is non-writing. A confirmed import is published on the public machinery site; you can unpublish or archive it later.
              </p>

              <div className="crm-import-actions">
                <button type="button" className="crm-ghost-btn" onClick={() => { setPreview(null); setSelectedCandidateKeys(new Set()); setError(''); }}>Discard preview</button>
                <button type="button" className="crm-btn-add-photo" onClick={runImport} disabled={busy || selectedMachines.length === 0 || storageBlocked} title={blockedTitle}>
                  <Check size={13} /> {busy
                    ? 'Writing selected machines…'
                    : `Confirm import ${selectedMachines.length} machine${selectedMachines.length === 1 ? '' : 's'}`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
