import { trials, type TrialRequest } from '../formats/trials.ts'

self.onmessage = ({ data: { variants, options } }: MessageEvent<TrialRequest>) => {
  try {
    self.postMessage({ results: variants.map((duel) => trials(duel, options)) })
  } catch (e) {
    self.postMessage({ error: (e as Error).message })
  }
}
