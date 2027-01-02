/**
 * The shots of one clip that the TV packages may show (tv-package.mjs runs one of these per clip, side by side: read one after the other,
 * and twice, they took 9 of a run's 45 minutes on 2 Jan 2027). Local, no paid call.
 *
 *   node ians/tv-shots.mjs clip.mp4 duration number most → { cuts, shots: [{ start, end, face }] }; face = somebody in it can be recognised (true when not known)
 *
 * Its own footage only: no graphic of the agency, no other outlet's mark, no phone number or plate, no silent talking heads.
 */
import { execFileSync } from 'node:child_process'
import { shotsFrom } from './haryana.mjs'
import { cleanShots, cutsOf, withoutHeads, withoutPlates } from './haryana-package.mjs'
import { evenly } from './tv.mjs'

/** At most so many of its shots are looked at, spread over its whole length. */
const [path, dur, n, most = 30] = process.argv.slice(2)
const ask = (mode, shots) => { try { return JSON.parse(execFileSync('python3', ['ians/ians_shots.py', mode, path, JSON.stringify(shots)], { stdio: ['ignore', 'pipe', 'inherit'] }).toString()) } catch { return {} } }

const cuts = cutsOf(path)
const all = evenly(shotsFrom(cuts, Number(dur), [], 0.1, 1.6), Number(most))
const { framed = [] } = all.length ? ask('frames', all) : {}
const own = withoutPlates(path, withoutHeads(path, cleanShots(path, all.filter((_, i) => !framed[i]), `out/tv-shot${n}-`)))
const { faces = [] } = own.length ? ask('faces', own) : {}
console.log(JSON.stringify({ cuts, shots: own.map(([start, end], i) => ({ start, end, face: faces[i] !== false })) }))
