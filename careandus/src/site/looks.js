// The three slides. Every slide is three real layers: scenery (panel), the person or hand (cut-out)
// and the colour, so a colour can change while the picture stays. `own` = the colour of the photo itself.
export const SLIDES = [
  {
    id: 'nails',
    looks: [
      { id: 'rose-chrome', dot: 'linear-gradient(135deg,#7d534d,#f3dcd5 45%,#b98a82 70%,#f7e9e4)' },
      { id: 'classic-red', dot: '#a80f1f' },
      { id: 'plum-cateye', dot: 'radial-gradient(circle at 45% 40%,#d3a3c8,#4b1c3f 62%)' },
      { id: 'gold', dot: 'linear-gradient(135deg,#8a6426,#f8e3a8 48%,#b98b3c)' },
      { id: 'milky', dot: '#f4e6df' },
    ],
    options: ['natural', 'square', 'oval', 'almond', 'coffin', 'stiletto'],
  },
  {
    id: 'hair',
    looks: [
      { id: 'rose', own: true, dot: 'linear-gradient(135deg,#a51f4c,#f08fa8)' },
      { id: 'copper', dot: 'linear-gradient(135deg,#7c2f12,#cf6a35)' },
      { id: 'espresso', dot: 'linear-gradient(135deg,#1c1210,#4a2f25)' },
      { id: 'honey', dot: 'linear-gradient(135deg,#8c6230,#e7c384)' },
      { id: 'cherry', dot: 'linear-gradient(135deg,#3a0c14,#8d1f33)' },
    ],
    options: ['global', 'balayage', 'babylights', 'money-piece', 'shadow-root'],
  },
  {
    id: 'beard',
    looks: [
      { id: 'natural', own: true, dot: 'linear-gradient(135deg,#0b0c0e,#33353a)' },
      { id: 'espresso', dot: 'linear-gradient(135deg,#1c1210,#4a2f25)' },
      { id: 'chestnut', dot: 'linear-gradient(135deg,#3c1d10,#7d4527)' },
      { id: 'henna', dot: 'linear-gradient(135deg,#4a180a,#a04a24)' },
    ],
    options: ['full', 'boxed', 'goatee', 'stubble'],
  },
];
