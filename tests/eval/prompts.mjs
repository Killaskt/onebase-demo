// Evaluation prompts. They are short and casual on purpose: the agent should do the thinking.
// The first one is the owner's real prompt from his iPhone test (the "before" result was a flat
// app with two forms). The other eight are deliberately very different kinds of app.
export const PROMPTS = [
  { slug: 'workout', prompt: 'want a workout app, I do cardio, upper body, lower body, and legs usually. So I need a way to track my workouts and see progress in my workouts. I want to save workouts really specifically and effectively. Keep in mind normal app dev practices and lifecycles and pages.' },
  { slug: 'plants', prompt: 'plant care tracker, watering fertilizer and stuff for my houseplants' },
  { slug: 'money', prompt: 'where does my money go' },
  { slug: 'habits', prompt: 'habit tracker' },
  { slug: 'reading', prompt: 'something for the books I read' },
  { slug: 'car', prompt: 'keep track of my car, gas and repairs' },
  { slug: 'sleep-mood', prompt: 'sleep and mood journal' },
  { slug: 'study', prompt: 'I want to time my study sessions for my classes' },
  { slug: 'bjj', prompt: 'jiu jitsu training log, classes, rolls and techniques I learn' },
];

// The 4-prompt real-model check for Phase 1b (opt-in, never in CI): a fresh workout, the owner's verbatim v4 edit
// request (an EDIT of the workout built by the first prompt: `base` names it), a packing list and one old prompt.
export const V4_EDIT = "Make each workout technique or cardio during an a workout into an active workout card then you can add a new rep to with a button to show that rep is competed, if you can't do this be clear about why and what's stopping you, or what abilities or ui features you need. I can request the dev";
export const SUBSET = [
  { slug: 'workout-fresh', prompt: 'Build me a workout tracker' },
  { slug: 'workout-v4-edit', prompt: V4_EDIT, edit: true, base: 'workout-fresh' },
  { slug: 'packing', prompt: 'packing list for my trip' },
  PROMPTS.find((p) => p.slug === 'reading'),
  // Shape variety (0.5.1): none of these is a log, so tabs + history + chart would be the wrong answer.
  { slug: 'stock-whatif', prompt: 'an app to simply calculate stock what ifs' },
  { slug: 'bill-split', prompt: 'split a dinner bill with friends, with tip' },
  { slug: 'wedding-guests', prompt: 'plan my wedding guest list' },
  { slug: 'bills-due', prompt: 'which of my bills are due soon' },
];
