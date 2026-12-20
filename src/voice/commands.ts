// Whole utterances only. Never interpret fragments of a conversation.
const commands = {
  'Spawn cube': /(?:spawn|create|add) (?:a |one )?cube/,
  'Spawn sphere': /(?:spawn|create|add) (?:a |one )?(?:sphere|ball)/,
  'Spawn torus': /(?:spawn|create|add) (?:a |one )?(?:torus|ring)/,
  'Delete selected object': /(?:delete|remove) (?:the )?(?:selected )?object/,
  'Clear all objects': /clear (?:all (?:the )?objects|(?:the )?scene)/,
  'Reset scene': /reset (?:the )?(?:scene|simulation)/,
  'Pause simulation': /(?:pause|stop) (?:the )?simulation/,
  'Resume simulation': /(?:start|resume|continue) (?:the )?simulation/,
  'Increase gravity': /(?:increase|raise) (?:the )?gravity/,
  'Decrease gravity': /(?:decrease|reduce|lower) (?:the )?gravity/,
  'Launch selected object': /launch (?:the )?(?:selected )?object/,
  '3D Playground':
    /(?:open|enter|go to) (?:the )?(?:(?:3d|3 d|three d) )?playground/,
  'Gesture Lab': /(?:open|enter|go to) (?:the )?gesture (?:lab|studio)/,
  'Game Arena': /(?:open|enter|go to) (?:the )?(?:game arena|neural strike)/,
  'AI Analytics': /(?:open|show) (?:the )?(?:(?:ai|a i) )?analytics/,
  'Toggle camera': /toggle (?:the )?(?:webcam|camera)/,
  'Start game': /start (?:the )?game/,
  'Pause game': /pause (?:the )?game/,
  'Resume game': /(?:resume|continue) (?:the )?game/,
  'Restart game': /restart (?:the )?game/,
  'Exit game': /(?:exit|quit|leave) (?:the )?game/,
}
export type Intent = keyof typeof commands
export const intents = Object.keys(commands) as Intent[]
const examples: Partial<Record<Intent, string>> = {
  '3D Playground': 'Enter playground',
  'Gesture Lab': 'Open gesture studio',
  'Game Arena': 'Open neural strike',
  'AI Analytics': 'Show analytics',
  'Spawn torus': 'Create a ring',
}
export const spokenCommand = (intent: Intent) => examples[intent] ?? intent
export function parseCommand(transcript: string) {
  const text = transcript
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/, '')
    .replace(/\s+/g, ' ')
    .replace(/^please,? /, '')
    .replace(/,? please$/, '')
  return (
    intents.find((intent) => commands[intent].exec(text)?.[0] === text) ?? null
  )
}
export const navigation = [
  '3D Playground',
  'Gesture Lab',
  'Game Arena',
  'AI Analytics',
]
export function confirmFirst(intent: Intent, page: string) {
  return (
    [
      'Delete selected object',
      'Clear all objects',
      'Reset scene',
      'Restart game',
      'Exit game',
    ].includes(intent) ||
    (navigation.includes(intent) &&
      page !== intent &&
      ['Game Arena', 'Gesture Lab'].includes(page))
  )
}
