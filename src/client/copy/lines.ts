// Epitaphs and survival lines. Drafts: the human edits these by hand before
// submission, so keep them as plain data with no cleverness in the code.
//
// Slots: {who} the forager ("u/name" or an old-timer's name)
//        {a} the mushroom with an article ("a striped funnel cap")
//        {the} the mushroom with "the" ("the striped funnel cap")
//        {colour} its colour word ("slate")

export type Epitaph = {
  text: string;
  /** Only used when this holds. Absent means always usable. */
  when?:
    | 'ringed'
    | 'bare'
    | 'spotted'
    | 'not spotted'
    | 'second bite or later'
    | 'first bite';
};

export const EPITAPHS: readonly Epitaph[] = [
  { text: 'Here lies {who}, who trusted {a}.' },
  { text: '{who}. Said it smelled fine.' },
  { text: 'In memory of {who}, who was fairly sure.' },
  { text: '{who} ate {a} so that you would not have to.' },
  { text: 'Here lies {who}. The {colour} ones, it turns out.' },
  { text: '{who}, taken from us mid-chew.' },
  { text: '{who} had a theory. The theory has been revised.' },
  { text: 'Sacred to the memory of {who}, and to {the} that did it.' },
  { text: '{who}. Survived by four uneaten mushrooms.', when: 'first bite' },
  { text: '{who} went back for seconds.', when: 'second bite or later' },
  {
    text: 'Here lies {who}, who thought the ring was decorative.',
    when: 'ringed',
  },
  {
    text: '{who} was told it was only the spotted ones.',
    when: 'not spotted',
  },
  {
    text: '{who}. Everyone warned them about the spots.',
    when: 'spotted',
  },
  { text: '{who} is no longer taking questions about {the}.' },
  { text: 'Here lies {who}, briefly an authority on mushrooms.' },
  { text: '{who}. Wrong, but usefully.' },
  { text: '{who} died as they lived: guessing.' },
  { text: 'In loving memory of {who}. The patch thanks you for the data.' },
  { text: '{who} looked at {a} and thought, probably.' },
  { text: '{who}. Cause of death: confidence.' },
  { text: '{who} peeled it first. It did not help.' },
  { text: '{who} cooked it thoroughly. That was never the problem.' },
  { text: 'Here rests {who}, who read the Log and ate it anyway.' },
  {
    text: '{who} was right about the last one.',
    when: 'second bite or later',
  },
  { text: '{who}. It did taste nice.' },
  { text: 'Here lies {who}, and most of {a}.' },
  { text: '{who} wanted to know. Now everyone does.' },
  { text: '{who} checked for a ring. There was none. There was still poison.', when: 'bare' },
  { text: '{who} has stopped foraging for the day.' },
  { text: 'Here lies {who}. It looked like the safe one.' },
];

export const SURVIVAL_LINES: readonly string[] = [
  'Nothing happens. This is the good outcome.',
  'Tastes of damp cardboard. You live.',
  'You wait. You continue to exist.',
  'Earthy. Nutty. Not fatal.',
  'Your tongue tingles for a moment, then thinks better of it.',
  'Perfectly edible. Probably always was.',
  'You feel exactly as you did before, which is the dream.',
  'Still here. Write it down.',
  'Chewy, with notes of survival.',
  'You swallow. The afternoon goes on.',
  'No ill effects, unless you count the taste.',
  'Alive, and a little smug about it.',
  'That one was food.',
  'It was fine. It was actually quite good.',
  'Not today.',
  'Your stomach files no complaint.',
  'Edible. Confirmed, rather than probably.',
  'You live to regret the next one.',
  'A bit gritty. You should have brushed it off.',
  'Somebody had to find out. It went well, this time.',
];
