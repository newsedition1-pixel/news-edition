import test from 'node:test'
import assert from 'node:assert/strict'
import { openingStretches, speakerOf } from './opening.mjs'

const whole = (s, text) => assert.equal(s.map((x) => x.text).join(' '), text)

test('who speaks, by the headline of the clip', () => {
  assert.equal(speakerOf('मनीष तिवारी: “मिडिल ईस्ट” पर “नकारात्मक प्रभाव”'), 'मनीष तिवारी')
  assert.equal(speakerOf('सैफ अब्बास: “ईरान इनको छोड़ेगा नहीं”'), 'सैफ अब्बास')
  assert.equal(speakerOf('Gurez Valley में हिमस्खलन का खतरा!'), '')
})

test('each speaker is named over their own picture (package of 2 Jan 2027, 6:30 PM)', () => {
  const text = 'ईरान पर हमलों को लेकर कांग्रेस सांसद मनीष तिवारी ने चिंता जताई, जबकि शिया धर्मगुरु सैयद सैफ अब्बास नकवी ने अमेरिका को चेतावनी दी।'
  const s = openingStretches(text, ['मनीष तिवारी', 'सैफ अब्बास'])
  assert.deepEqual(s.map((x) => x.clip), [0, 1])
  assert.ok(s[1].text.startsWith('जबकि शिया धर्मगुरु') || s[1].text.startsWith('शिया धर्मगुरु'), s[1].text)
  assert.ok(!s[0].text.includes('सैफ') && s[1].from > 0.4 && s[1].from < 0.6, JSON.stringify(s))
  whole(s, text)
})

test('the first picture is the first person named, not the first clip', () => {
  const s = openingStretches('गठबंधन पर अखिलेश यादव ने बयान दिया और केशव प्रसाद मौर्य ने पलटवार किया।', ['केशव मौर्य', 'अखिलेश यादव'])
  assert.deepEqual(s.map((x) => x.clip), [1, 0])
})

test('no change without a second name, and none for a shared part of a name or a stranger', () => {
  const one = (text, sp, clip = 0) => { const s = openingStretches(text, sp); assert.equal(s.length, 1, JSON.stringify(s)); assert.equal(s[0].clip, clip); whole(s, text) }
  one('ईरान पर हमलों के बाद देश में प्रतिक्रियाएं आई हैं।', ['मनीष तिवारी', 'सैफ अब्बास'])
  one('अब्बास ने कहा कि हालात बिगड़ेंगे।', ['यासूब अब्बास', 'सैफ अब्बास'])
  one('डोनाल्ड ट्रंप के फैसले पर सैफ अब्बास ने नाराजगी जताई।', ['मनीष तिवारी', 'सैफ अब्बास'], 1)
  one('', ['मनीष तिवारी', 'सैफ अब्बास'])
})

test('names close together do not make the picture flicker: nobody is shown there', () => {
  const text = 'मनीष तिवारी, सैफ अब्बास, नसीम सिद्दीकी और अखिलेश यादव ने ईरान पर हुए हमलों के बारे में अपनी बात रखी है, सुनिए किसने क्या कहा।'
  const s = openingStretches(text, ['मनीष तिवारी', 'सैफ अब्बास', 'नसीम सिद्दीकी', 'अखिलेश यादव'])
  assert.equal(s[0].neutral, true)
  for (let i = 1; i < s.length; i++) assert.ok(s[i].from - s[i - 1].from >= 0.16)
  whole(s, text)
})
