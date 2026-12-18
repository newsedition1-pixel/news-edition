import test from 'node:test'
import assert from 'node:assert/strict'
import { blockReason, careIssues, careKinds, carePrompt, HELPLINE_LINE, inflammatoryCommunal } from './xcare'
import { alertTweetText, checkAlertLine } from './xalert'

test('careKinds: the sensitive subjects of a story', () => {
  assert.deepEqual(careKinds('Woman gang-raped in moving bus in Delhi'), ['sexual-violence'])
  assert.deepEqual(careKinds('Minor girl kidnapped and murdered in Rohtak'), ['child-victim'])
  assert.deepEqual(careKinds('Student ends his life in Kota hostel'), ['suicide'])
  assert.deepEqual(careKinds('Supreme Court refuses to interfere with Sambhal Shahi Jama Masjid survey order'), ['communal'])
  assert.deepEqual(careKinds('Earthquake hits Hokkaido'), [])
})

test('inflammatoryCommunal: religious groups cast as attackers or victims', () => {
  assert.equal(inflammatoryCommunal('Muslim man lynched by mob in Jharkhand'), true)
  assert.equal(inflammatoryCommunal('Hindu mob attacks shops in town'), true)
  assert.equal(inflammatoryCommunal('Mosque survey: Supreme Court refuses to interfere'), false)
  assert.equal(blockReason('Clashes after procession, internet suspended in Nuh'), null)
})

test('careIssues: a sexual-violence or child-victim line names nobody and no locality', () => {
  const care = careKinds('Minor girl raped in Rohtak village, accused arrested')
  assert.ok(careIssues('Police in Haryana have arrested a man accused of raping a minor girl, officials said.', care).length === 0)
  const named = careIssues('Police arrested Ramesh Kumar for raping a minor girl in Kharkhoda village, Haryana.', care)
  assert.equal(named.length, 1)
  assert.match(named[0], /Ramesh, Kumar, Kharkhoda/)
  assert.ok(careIssues('A woman was raped in a moving bus in New Delhi, police said on Thursday.', ['sexual-violence']).length === 0)
})

test('careIssues: suicide lines carry no method and no "committed suicide"', () => {
  assert.equal(careIssues('A student in Kota, Rajasthan, died by suicide in a hostel, police said.', ['suicide']).length, 0)
  assert.equal(careIssues('A student hanged himself in a Kota hostel, police said.', ['suicide']).length, 1)
  assert.equal(careIssues('A student committed suicide in a Kota hostel, police said.', ['suicide']).length, 1)
})

test('careIssues: a communal line names no religious group', () => {
  assert.equal(careIssues('Supreme Court refuses to halt the survey of a mosque in Sambhal, Uttar Pradesh.', ['communal']).length, 0)
  assert.equal(careIssues('Muslims protest as Supreme Court allows survey of mosque in Sambhal.', ['communal']).length, 1)
})

test('carePrompt: one extra rule per kind', () => {
  assert.equal(carePrompt([]).length, 0)
  assert.equal(carePrompt(['sexual-violence', 'child-victim', 'suicide']).length, 2)
})

test('checkAlertLine applies the care rules', () => {
  const input = {
    reports: [
      { title: 'Ramesh Kumar held for raping minor in Kharkhoda, Haryana', summary: 'Police arrested Ramesh Kumar.' },
      { title: 'Haryana: man arrested for rape of minor girl in Kharkhoda', summary: 'Ramesh Kumar was arrested.' },
    ],
    care: careKinds('raping minor girl'),
  }
  const issues = checkAlertLine('Police in Haryana arrested Ramesh Kumar over the rape of a minor girl in Kharkhoda.', input, [])
  assert.ok(issues.some((i) => /identify the victim/.test(i)))
})

test('alertTweetText: a suicide alert always carries the helpline', () => {
  const text = alertTweetText('A student in Kota, Rajasthan, died by suicide in a hostel, police said.', ['#Kota', '#NewsEdition'], ['suicide'])
  assert.ok(text.includes(HELPLINE_LINE))
  assert.ok(text.includes('14416'))
  assert.ok(!alertTweetText('Earthquake hits Hokkaido, Japan, with no damage reported yet.', ['#Japan']).includes('14416'))
})
