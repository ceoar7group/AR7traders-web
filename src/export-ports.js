// Export ports the AR7 desk quotes to.
//
// One list, two jobs. The China cars page pairs these ports with its own car
// freight ranges (src/lhd.jsx); the machinery desk cannot do that honestly —
// machine freight depends on the unit's dimensions and weight, the flat-rack or
// container space it needs and the port pair — so it offers the same ports and
// quotes the freight in writing instead of printing a number it would have to
// guess. Idiomatic English label first, because that is what the buyer reads.
export const EXPORT_PORTS = [
  'Karachi, Pakistan',
  'Port Qasim, Pakistan',
  'Jebel Ali, UAE',
  'Aqaba, Jordan',
  'Mombasa, Kenya',
  'Dar es Salaam, Tanzania',
  'Lagos, Nigeria',
  'Durban, South Africa',
  'Santos, Brazil',
  'Callao, Peru'
];

export default EXPORT_PORTS;
