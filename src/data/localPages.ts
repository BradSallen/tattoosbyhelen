import { FINE_LINE_PATH, NEARBY_TOWNS, WOMEN_PATH } from '../seo/routes';

export interface LocalPageContent {
  path: string;
  heading: string;
  intro: string;
  sections: { heading: string; paragraphs: string[]; pieceIds?: string[] }[];
  questions: { question: string; answer: string }[];
  related: { to: string; label: string };
}

const townList = `${NEARBY_TOWNS.slice(0, -1).join(', ')} and ${NEARBY_TOWNS[NEARBY_TOWNS.length - 1]}`;

const WHERE = {
  question: 'Where is Helen based?',
  answer: `Helen tattoos in Reading, Berkshire. Enquiries are welcome from Reading and the surrounding area, including ${townList}.`,
};

const BOOKING = {
  question: 'How do I book?',
  answer:
    'Send an enquiry from this website with your idea, where you would like it and a reference photo if you have one. Helen replies to arrange a one-to-one appointment, and your booking is confirmed directly with her.',
};

const AGE = {
  question: 'Do I need to bring ID?',
  answer:
    'Yes. You must be 18 or over to be tattooed in the UK. Bring a passport, photocard driving licence or PASS card to your appointment. Photos and screenshots of ID can’t be accepted.',
};

export const LOCAL_PAGES: LocalPageContent[] = [
  {
    path: FINE_LINE_PATH,
    heading: 'Fine Line Tattoos in Reading, Berkshire',
    intro:
      'Helen is a tattoo artist in Reading who specialises in fine line work: delicate florals, handwritten script, tiny designs and soft dotwork shading. Every tattoo on this page is one of hers.',
    sections: [
      {
        heading: 'Floral and botanical fine line',
        paragraphs: [
          'Flowers suit fine line tattooing because thin stems and light shading keep the detail without heavy black. Birth-month flowers are a good way to represent family, with one bloom for each person.',
          'Most of these took between one and a half and three hours. A larger piece that wraps around the arm takes longer.',
        ],
        pieceIds: ['birth-month-bouquet', 'meadow-wildflower-stem', 'botanical-floral-heart', 'daisy-meadow-sleeve'],
      },
      {
        heading: 'Script, names and small tattoos',
        paragraphs: [
          'Names, dates and short phrases can be done in under an hour. Very small lettering needs enough space around each letter to stay readable as the tattoo settles, so Helen will talk through size with you first.',
        ],
        pieceIds: ['polly-script', 'angel-number-777', 'micro-ladybird', 'wrist-fine-line-monogram'],
      },
      {
        heading: 'Animals and dotwork',
        paragraphs: [
          'Dotwork, also called stippling, builds shade from many small dots. It gives animals and illustrated pieces a soft texture that sits well beside fine lines.',
        ],
        pieceIds: ['trio-fluttering-butterflies', 'blossom-songbirds', 'stippled-seahorse', 'fairy-frog-toadstools'],
      },
    ],
    questions: [
      {
        question: 'What is a fine line tattoo?',
        answer:
          'A fine line tattoo uses very thin lines and light shading instead of bold outlines. It suits flowers, script, small symbols and detailed illustrations.',
      },
      {
        question: 'How long does a fine line tattoo take?',
        answer:
          'As a guide from Helen’s own work, a small word or symbol takes 30 to 60 minutes, a floral piece one and a half to three hours, and a half-sleeve three and a half hours or more.',
      },
      {
        question: 'How long does it take to heal?',
        answer:
          'Typically 7 to 10 days on the wrist, 10 to 14 days on the arm, and two to three weeks on the back or thigh. How a fine line tattoo heals depends on your skin and on following the aftercare Helen gives you.',
      },
      BOOKING,
      WHERE,
      AGE,
    ],
    related: { to: WOMEN_PATH, label: 'See tattoo ideas for women, by meaning and placement' },
  },
  {
    path: WOMEN_PATH,
    heading: 'Tattoos for Women in Reading, Berkshire',
    intro:
      'Helen is a female tattoo artist in Reading, offering calm one-to-one appointments. Here are ideas from her own work, with honest notes on placement, comfort and time if you are still deciding.',
    sections: [
      {
        heading: 'Back, shoulder and rib tattoos',
        paragraphs: [
          'Florals that follow the shoulder blade or spine are easy to cover for work and easy to show when you want to. The ribs suit small script and slim horizontal designs, and are usually more tender than the arm.',
          'If you would feel more comfortable being tattooed by a woman, particularly on the ribs, back or thigh, you will be with Helen throughout.',
        ],
        pieceIds: ['shoulder-floral-garland', 'celestial-sun-cross', 'you-are-loved-script', 'blossom-songbirds'],
      },
      {
        heading: 'Family, matching and memorial tattoos',
        paragraphs: [
          'Many of Helen’s pieces mark a person, a pet or a moment. She can work from real handwriting, fingerprints, baby footprints and paw prints, so bring the clearest copy you have.',
        ],
        pieceIds: ['family-names-floral-stem', 'matching-family-trees', 'baby-portrait-footprints', 'memorial-paw-4163'],
      },
      {
        heading: 'First tattoos',
        paragraphs: [
          'The inner forearm and upper arm are good places to start. They are among the more comfortable areas, they heal in around 10 to 14 days, and you can sit relaxed while Helen works.',
        ],
        pieceIds: ['wildflower-berry-stem', 'trio-fluttering-butterflies', 'sunflower-sophie', 'micro-ladybird'],
      },
    ],
    questions: [
      {
        question: 'Is there a female tattoo artist in Reading?',
        answer:
          'Yes. Helen is a female tattoo artist in Reading, Berkshire, working one-to-one on fine line, floral, script and keepsake tattoos.',
      },
      {
        question: 'Where does a tattoo hurt least?',
        answer:
          'It varies from person to person, but the upper arm, forearm and outer thigh are usually the most comfortable. The ribs are usually more tender.',
      },
      {
        question: 'Can I be tattooed while pregnant or breastfeeding?',
        answer:
          'No. Helen does not tattoo during pregnancy or while breastfeeding. A gift voucher is valid for 6 months if you would like to plan ahead.',
      },
      {
        question: 'Can I buy a tattoo as a gift?',
        answer:
          'Yes. Helen’s gift vouchers run from £25 to £500 and are valid for 6 months. The person receiving it must be 18 or over.',
      },
      BOOKING,
      WHERE,
      AGE,
    ],
    related: { to: FINE_LINE_PATH, label: 'See more fine line tattoos by Helen in Reading' },
  },
];
