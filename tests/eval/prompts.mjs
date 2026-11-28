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
