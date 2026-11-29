// The question to the model and the reading of its answer.
import { settings } from './settings.js';

const NAMES = settings.rules.map((rule) => rule.name);

/** The rules in plain words, as the model's system message. */
export const SYSTEM = [
  'You check one picture for a chat app. Decide whether one of these rules applies.',
  ...settings.rules.map((rule) => `${rule.name}: ${rule.sentence}`),
  'If a rule applies, answer with the verdict stop and the name of the first rule that applies. If none applies, answer with the verdict pass and the rule none.',
].join('\n');

/** The form Ollama forces the answer into: a pass names no rule, a stop names one of ours. */
export const FORMAT = {
  anyOf: [
    {
      type: 'object',
      properties: { verdict: { type: 'string', enum: ['pass'] }, rule: { type: 'string', enum: ['none'] } },
      required: ['verdict', 'rule'],
      additionalProperties: false,
    },
    {
      type: 'object',
      properties: { verdict: { type: 'string', enum: ['stop'] }, rule: { type: 'string', enum: NAMES } },
      required: ['verdict', 'rule'],
      additionalProperties: false,
    },
  ],
};

/** The body of the one request to Ollama for one picture (base64 of a JPEG). */
export function question(imageBase64) {
  return {
    model: settings.model,
    stream: false,
    think: false,
    keep_alive: -1,
    options: { temperature: 0, num_predict: 60 },
    format: FORMAT,
    messages: [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: 'Check this picture.', images: [imageBase64] },
    ],
  };
}

/** The two answers the form allows, as text: the names in this order, each once, nothing beside them. */
const PASS = /^\s*\{\s*"verdict"\s*:\s*"pass"\s*,\s*"rule"\s*:\s*"none"\s*\}\s*$/;
const STOP = /^\s*\{\s*"verdict"\s*:\s*"stop"\s*,\s*"rule"\s*:\s*"([a-z]{2,20})"\s*\}\s*$/;

/**
 * Reads Ollama's answer to one picture. Returns { verdict: 'pass' },
 * { verdict: 'stop', rule } or null when the answer cannot be read.
 *
 * The answer's text is held against the two forms themselves, not parsed
 * as JSON: only the text { "verdict": "pass", "rule": "none" } is a pass,
 * and only a stop that names one of our rules is a stop. Everything else
 * is null: a pass that names a rule, a stop that names none, a third
 * field, a name written twice, words before or after, a cut answer. The
 * form forced on the model allows none of those, so one of them means
 * that the form was not kept.
 */
export function readAnswer(answer) {
  if (answer === null || typeof answer !== 'object' || answer.done !== true || answer.done_reason !== 'stop') return null;
  const content = answer.message?.content;
  if (typeof content !== 'string') return null;
  if (PASS.test(content)) return { verdict: 'pass' };
  const stop = STOP.exec(content);
  if (stop !== null && NAMES.includes(stop[1])) return { verdict: 'stop', rule: stop[1] };
  return null;
}
