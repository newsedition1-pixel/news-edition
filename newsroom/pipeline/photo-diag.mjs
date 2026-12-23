// Temporary check: the photo search for today's leaders. Posts nothing.
import { findPhoto, sameNameAs, bareName } from './quotephoto.mjs'
console.log('bare', bareName('प्रधानमंत्री नरेंद्र मोदी'), '|', bareName('PM Narendra Modi'))
console.log('same', sameNameAs('इक़रा हसन चौधरी', { name: 'इकरा हसन' }), sameNameAs('Iqra Hasan Choudhary', { nameEn: 'Ikra Hasan' }), sameNameAs('Akhilesh Yadav', { nameEn: 'Mulayam Singh Yadav' }), sameNameAs('Rahul Gandhi', { nameEn: 'Sonia Gandhi' }))
const people = [
  ['प्रधानमंत्री नरेंद्र मोदी', 'Narendra Modi'], ['मोहन भागवत', 'Mohan Bhagwat'], ['जॉन ब्रिटास', 'John Brittas'], ['इकरा हसन', 'Ikra Hasan'],
  ['मदन राठौर', 'Madan Rathore'], ['अश्विनी वैष्णव', 'Ashwini Vaishnaw'], ['मोहम्मद शमी', 'Mohammed Shami'], ['रवि किशन', 'Ravi Kishan'],
  ['योगी आदित्यनाथ', 'Yogi Adityanath'], ['अखिलेश यादव', 'Akhilesh Yadav'], ['मायावती', 'Mayawati'], ['केशव प्रसाद मौर्य', 'Keshav Prasad Maurya'],
  ['ब्रजेश पाठक', 'Brajesh Pathak'], ['राहुल गांधी', 'Rahul Gandhi'], ['अमित शाह', 'Amit Shah'], ['ओम प्रकाश राजभर', 'Om Prakash Rajbhar'],
]
let ok = 0
for (const [name, nameEn] of people) {
  const r = await findPhoto({ name, nameEn })
  if (r) ok++
  console.log(r ? `OK   ${nameEn}: ${r.qid} ${r.file} (${r.licence})` : `NONE ${nameEn}`)
}
console.log(`${ok}/${people.length} with a photo`)
