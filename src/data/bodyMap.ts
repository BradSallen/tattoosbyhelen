export interface BodyMapPin {
  placement: string;
  label: string;
  view: 'front' | 'back';
  cx: number;
  cy: number;
}

// Coordinates in viewBox "0 0 180 390"
export const BODY_MAP_PINS: BodyMapPin[] = [
  { placement: 'shoulder', label: 'Collarbone / Shoulder', view: 'front', cx: 64, cy: 90 },
  { placement: 'upper-arm', label: 'Upper Arm & Shoulder', view: 'front', cx: 132, cy: 122 },
  { placement: 'forearm-botanical', label: 'Inner Forearm', view: 'front', cx: 43, cy: 162 },
  { placement: 'forearm-keepsake', label: 'Forearm Keepsake', view: 'front', cx: 137, cy: 162 },
  { placement: 'wrist', label: 'Inner Wrist', view: 'front', cx: 36, cy: 196 },
  { placement: 'ribs', label: 'Ribcage / Side', view: 'front', cx: 112, cy: 138 },
  { placement: 'thigh', label: 'Outer Thigh', view: 'front', cx: 110, cy: 236 },
  { placement: 'lower-leg', label: 'Knee & Lower Leg', view: 'front', cx: 70, cy: 306 },
  { placement: 'ankle', label: 'Ankle / Foot', view: 'front', cx: 109, cy: 356 },
  { placement: 'spine', label: 'Upper Back & Spine', view: 'back', cx: 90, cy: 106 },
];

export function getPinForPlacement(placement: string): BodyMapPin {
  const found = BODY_MAP_PINS.find((p) => p.placement === placement);
  return (
    found || {
      placement: 'other',
      label: 'Custom Placement',
      view: 'front',
      cx: 90,
      cy: 150,
    }
  );
}
