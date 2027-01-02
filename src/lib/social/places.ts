/**
 * Spelling of Indian place names in a breaking line (owner 2 Jan 2027, "Spelling fix live karo"). On 2 Jan 2027 an alert went out with
 * "Andhra Pradeh" on X, Facebook and Telegram: the slip was in the publisher's own headline, the writer copied it into both languages,
 * and the second reader refused it once and passed it 16 minutes later. A list in code gives the same answer every time.
 *
 * A word is called a slip only when it is one letter away from a listed name, is not itself a name or an ordinary word we know, and
 * does not stand inside a person's name ("Suraj Kumar" is not Surat). Foreign places and people's names are not covered. Pure.
 */

/** English spellings (the first is the one we use) = Hindi spellings (the first is the one we use). */
const LIST = `
Andhra Pradesh=आंध्र प्रदेश|आन्ध्र प्रदेश|आंध्र
Arunachal Pradesh=अरुणाचल प्रदेश|अरुणाचल
Assam=असम
Bihar=बिहार
Chhattisgarh=छत्तीसगढ़
Goa=गोवा
Gujarat=गुजरात
Haryana=हरियाणा
Himachal Pradesh=हिमाचल प्रदेश|हिमाचल
Jharkhand=झारखंड|झारखण्ड
Karnataka=कर्नाटक
Kerala=केरल
Madhya Pradesh=मध्य प्रदेश|मध्यप्रदेश|एमपी
Maharashtra=महाराष्ट्र
Manipur=मणिपुर
Meghalaya=मेघालय
Mizoram=मिजोरम
Nagaland=नागालैंड|नगालैंड
Odisha|Orissa=ओडिशा|उड़ीसा
Punjab=पंजाब
Rajasthan=राजस्थान
Sikkim=सिक्किम
Tamil Nadu|Tamilnadu=तमिलनाडु|तमिल नाडु
Telangana|Telengana=तेलंगाना
Tripura=त्रिपुरा
Uttar Pradesh=उत्तर प्रदेश|यूपी|उप्र
Uttarakhand=उत्तराखंड|उत्तराखण्ड
West Bengal=पश्चिम बंगाल|बंगाल
Jammu=जम्मू
Kashmir=कश्मीर
Ladakh=लद्दाख
Puducherry|Pondicherry=पुडुचेरी|पुदुचेरी
Chandigarh=चंडीगढ़
Delhi=दिल्ली
Lakshadweep=लक्षद्वीप
Andaman=अंडमान
Agra=आगरा
Aligarh=अलीगढ़
Ambedkar Nagar=अंबेडकर नगर|अंबेडकरनगर
Amethi=अमेठी
Amroha=अमरोहा
Auraiya=औरैया
Ayodhya=अयोध्या
Azamgarh=आजमगढ़
Baghpat=बागपत
Bahraich=बहराइच
Ballia=बलिया
Balrampur=बलरामपुर
Banda=बांदा
Barabanki=बाराबंकी
Bareilly=बरेली
Basti=बस्ती
Bhadohi=भदोही
Bijnor=बिजनौर
Budaun|Badaun=बदायूं
Bulandshahr|Bulandshahar=बुलंदशहर
Chandauli=चंदौली
Chitrakoot=चित्रकूट
Deoria=देवरिया
Etah=एटा
Etawah=इटावा
Farrukhabad=फर्रुखाबाद
Fatehpur=फतेहपुर
Firozabad=फिरोजाबाद
Ghaziabad=गाजियाबाद
Ghazipur=गाजीपुर
Gonda=गोंडा
Gorakhpur=गोरखपुर
Hamirpur=हमीरपुर
Hapur=हापुड़
Hardoi=हरदोई
Hathras=हाथरस
Jalaun=जालौन
Jaunpur=जौनपुर
Jhansi=झांसी
Kannauj=कन्नौज
Kanpur=कानपुर
Kasganj=कासगंज
Kaushambi=कौशांबी|कौशाम्बी
Kushinagar=कुशीनगर
Lakhimpur=लखीमपुर
Lalitpur=ललितपुर
Lucknow=लखनऊ
Maharajganj=महाराजगंज|महराजगंज
Mahoba=महोबा
Mainpuri=मैनपुरी
Mathura=मथुरा
Meerut=मेरठ
Mirzapur=मिर्जापुर
Moradabad=मुरादाबाद
Muzaffarnagar=मुजफ्फरनगर
Noida=नोएडा
Pilibhit=पीलीभीत
Pratapgarh=प्रतापगढ़
Prayagraj=प्रयागराज
Rae Bareli|Raebareli=रायबरेली
Rampur=रामपुर
Saharanpur=सहारनपुर
Sambhal=संभल
Shahjahanpur=शाहजहांपुर
Shamli=शामली
Shravasti=श्रावस्ती
Siddharthnagar=सिद्धार्थनगर
Sitapur=सीतापुर
Sonbhadra=सोनभद्र
Sultanpur=सुल्तानपुर|सुलतानपुर
Unnao=उन्नाव
Varanasi=वाराणसी|बनारस
Ahmedabad|Ahmadabad=अहमदाबाद
Ajmer=अजमेर
Akola=अकोला
Almora=अल्मोड़ा
Alwar=अलवर
Ambala=अंबाला
Amravati|Amaravati=अमरावती
Amritsar=अमृतसर
Anantapur=अनंतपुर
Anantnag=अनंतनाग
Aurangabad=औरंगाबाद
Balasore=बालासोर
Bandipora|Bandipore=बांदीपोरा
Baramulla=बारामूला|बारामुला
Barmer=बाड़मेर
Bathinda|Bhatinda=बठिंडा
Begusarai=बेगूसराय
Belagavi|Belgaum=बेलगावी
Bengaluru|Bangalore=बेंगलुरु|बेंगलुरू|बेंगलूरु|बैंगलोर
Bhagalpur=भागलपुर
Bharatpur=भरतपुर
Bhilwara=भीलवाड़ा
Bhopal=भोपाल
Bhubaneswar|Bhubaneshwar=भुवनेश्वर
Bikaner=बीकानेर
Bilaspur=बिलासपुर
Budgam=बडगाम
Chamba=चंबा
Chamoli=चमोली
Chennai|Madras=चेन्नई
Coimbatore=कोयंबटूर|कोयंबतूर
Cuttack=कटक
Darbhanga=दरभंगा
Darjeeling=दार्जिलिंग
Dehradun=देहरादून
Dhanbad=धनबाद
Dharamshala|Dharamsala=धर्मशाला
Dibrugarh=डिब्रूगढ़
Faridabad=फरीदाबाद
Ganderbal=गांदरबल
Gandhinagar=गांधीनगर
Gangtok=गंगटोक
Gaya=गया
Guntur=गुंटूर
Gurdaspur=गुरदासपुर
Gurez=गुरेज
Gurugram|Gurgaon=गुरुग्राम|गुड़गांव
Guwahati=गुवाहाटी
Gwalior=ग्वालियर
Haldwani=हल्द्वानी
Haridwar=हरिद्वार
Hisar=हिसार
Hoshiarpur=होशियारपुर
Howrah=हावड़ा
Hubballi|Hubli=हुबली
Hyderabad=हैदराबाद
Imphal=इंफाल|इम्फाल
Indore=इंदौर
Jabalpur=जबलपुर
Jaipur=जयपुर
Jaisalmer=जैसलमेर
Jalandhar=जालंधर
Jamnagar=जामनगर
Jamshedpur=जमशेदपुर
Jodhpur=जोधपुर
Joshimath=जोशीमठ
Kakinada=काकीनाडा
Kalaburagi|Gulbarga=कलबुर्गी
Karimnagar=करीमनगर
Karnal=करनाल
Kargil=कारगिल
Katihar=कटिहार
Kedarnath=केदारनाथ
Kishtwar=किश्तवाड़
Kochi|Cochin=कोच्चि
Kohima=कोहिमा
Kolhapur=कोल्हापुर
Kolkata|Calcutta=कोलकाता
Kozhikode|Calicut=कोझिकोड
Kullu=कुल्लू
Kulgam=कुलगाम
Kupwara=कुपवाड़ा
Kurnool=कुरनूल
Kurukshetra=कुरुक्षेत्र
Ludhiana=लुधियाना
Madurai=मदुरै
Manali=मनाली
Mangaluru|Mangalore=मंगलुरु|मंगलौर
Mohali=मोहाली
Motihari=मोतिहारी
Mumbai|Bombay=मुंबई
Munger=मुंगेर
Murshidabad=मुर्शिदाबाद
Mussoorie=मसूरी
Muzaffarpur=मुजफ्फरपुर
Mysuru|Mysore=मैसूर|मैसूरु
Nagaur=नागौर
Nagpur=नागपुर
Nainital=नैनीताल
Nalanda=नालंदा
Nanded=नांदेड़
Nashik|Nasik=नासिक
Nellore=नेल्लोर
Nizamabad=निजामाबाद
Pahalgam=पहलगाम
Palghar=पालघर
Panaji|Panjim=पणजी
Panchkula=पंचकूला
Panipat=पानीपत
Pathankot=पठानकोट
Patiala=पटियाला
Patna=पटना
Pithoragarh=पिथौरागढ़
Poonch=पुंछ
Porbandar=पोरबंदर
Pulwama=पुलवामा
Pune=पुणे
Purnia|Purnea=पूर्णिया
Raipur=रायपुर
Rajkot=राजकोट
Rajouri=राजौरी
Ramban=रामबन
Ranchi=रांची
Rishikesh=ऋषिकेश
Rohtak=रोहतक
Rudraprayag=रुद्रप्रयाग
Sabarimala=सबरीमाला|सबरीमला
Samastipur=समस्तीपुर
Samba=सांबा
Secunderabad=सिकंदराबाद
Shillong=शिलांग
Shimla|Simla=शिमला
Shivamogga|Shimoga=शिवमोगा
Shopian=शोपियां
Sikar=सीकर
Silchar=सिलचर
Siliguri=सिलीगुड़ी
Sirsa=सिरसा
Solapur|Sholapur=सोलापुर
Sonipat|Sonepat=सोनीपत
Srinagar=श्रीनगर
Surat=सूरत
Thane=ठाणे
Thiruvananthapuram|Trivandrum=तिरुवनंतपुरम
Thrissur=त्रिशूर
Tiruchirappalli=तिरुचिरापल्ली
Tirupati=तिरुपति
Udaipur=उदयपुर
Udhampur=उधमपुर
Ujjain=उज्जैन
Vadodara|Baroda=वडोदरा
Vijayawada=विजयवाड़ा
Visakhapatnam|Vizag=विशाखापत्तनम|विशाखापट्टनम
Warangal=वारंगल
Wayanad=वायनाड
`

interface Place {
  /** Our English spelling. */
  name: string
  en: string[]
  hi: string[]
}

const PLACES: Place[] = LIST.trim()
  .split('\n')
  .map((row) => {
    const [en, hi] = row.split('=').map((s) => s.split('|').map((t) => t.trim()))
    return { name: en[0], en, hi }
  })

/** Places whose near neighbours are people, other countries or common words (Shamli and Shami, Belgaum and Belgium): never guessed at. */
const TOO_CLOSE = new Set(
  ('shamli ramban mathura guntur belgaum karnal chamba munger madras bombay cochin deoria nagaur nanded kohima manali mohali hathras mahoba jalaun ballia ' +
    'etawah barmer cuttack kullu unnao amroha bengal').split(' '),
)
/** Short names are too close to ordinary words and people's names; these three are clear enough. */
const SHORT_BUT_CLEAR = new Set(['gurez', 'delhi', 'bihar'])
const ALL_WORDS = new Set(PLACES.flatMap((p) => p.en.flatMap((n) => n.toLowerCase().split(' '))))
const TARGETS = [...new Set(PLACES.flatMap((p) => p.en.flatMap((n) => n.split(' '))))].filter((w) => !TOO_CLOSE.has(w.toLowerCase()) && (w.length >= 6 || SHORT_BUT_CLEAR.has(w.toLowerCase())))

/** Real names and words that stand one letter away from a listed place. */
const NOT_SLIPS = new Set(
  ('gujrat bashar madame mandira ranchu rajpur raigad raigarh jajpur ramnagar kannur kamrup lalitpur indira kargal pathan sultana firozpur ferozepur ' +
    'ferozabad sambhar nagaon bhandara madura madhura karnak patial keralite assamese goan tirupur keralam bidar baramula vishakhapatnam ' +
    'sambalpur raichur krishnanagar chandrapur ahmednagar bhavnagar bhusawal malegaon').split(' '),
)

/** Words that may stand beside a place in capitals without making it a person's name. */
const BESIDE = new Set(
  ('valley district police city town village region sector border airport station highway court division state government assembly university hospital road ' +
    'north south east west central northern southern eastern western new old greater in at from near the a an and of on two three four five six seven eight nine ten ' +
    'nagar pradesh bengal nadu rural urban zoo temple high chief minister cm dm sp ssp').split(' '),
)

/** One letter added, dropped, changed, or two neighbours swapped. */
function oneSlipApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false
  return distance(a, b) === 1
}

/** Edit distance with a swap of two neighbours counted as one. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)))
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1]
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (same ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  return d[a.length][b.length]
}

export interface PlaceSlip {
  wrong: string
  right: string
}

/** The listed name a word misspells, or null. */
function slipOf(word: string): string | null {
  const w = word.toLowerCase()
  // "Punjabi", "Kanpuri": of that place, spelled right.
  if (w.length < 5 || ALL_WORDS.has(w) || NOT_SLIPS.has(w) || ALL_WORDS.has(w.replace(/[is]$/, ''))) return null
  return TARGETS.find((t) => t[0].toLowerCase() === w[0] && oneSlipApart(w, t.toLowerCase())) ?? null
}

const bare = (token: string) => token.replace(/^[^A-Za-z]+/, '').replace(/['’]s\b.*$/, '').replace(/[^A-Za-z]+$/, '')

/**
 * Misspelled Indian places in an English line. `anywhere` also looks at words inside a run of capitals (a headline in title case),
 * where a person's name cannot be told from a place: good enough to know a right spelling, never to call a line wrong.
 */
export function placeSlips(text: string, anywhere = false): PlaceSlip[] {
  const tokens = text.split(/\s+/)
  const out = new Map<string, PlaceSlip>()
  const nameBeside = (token: string | undefined, before: boolean): boolean => {
    if (!token) return false
    // "Lucknow: Suresh ..." and "..., Kanpir" are two things, not one name.
    if (before && /[,:;.()"”]$/.test(token)) return false
    const w = bare(token)
    return /^[A-Z][a-z]/.test(w) && !BESIDE.has(w.toLowerCase()) && !ALL_WORDS.has(w.toLowerCase())
  }
  tokens.forEach((token, i) => {
    const word = bare(token)
    if (!/^[A-Z][a-z]+$/.test(word)) return
    const right = slipOf(word)
    if (!right) return
    const ends = /[,:;.()"”]$/.test(token)
    if (!anywhere && (nameBeside(tokens[i - 1], true) || (!ends && nameBeside(tokens[i + 1], false)))) return
    out.set(word, { wrong: word, right })
  })
  return [...out.values()]
}

/** The right spellings of places the reports misspell: a line that corrects the slip must not read as naming something new. */
export const correctedPlaces = (reports: string): string => placeSlips(reports, true).map((s) => s.right).join(' ')

/** Hindi with the spelling differences that are no fault taken out: nukta, chandrabindu, hyphen, spaces. */
const plainHindi = (s: string) => s.normalize('NFD').replace(/\u093C/g, '').replace(/\u0901/g, '\u0902').replace(/[\u200B-\u200D]/g, '').replace(/[-–—]/g, ' ').replace(/\s+/g, ' ')

const hindiWords = (s: string) => plainHindi(s).split(/[^\u0900-\u0963\u0966-\u097F]+/u).filter(Boolean)

/**
 * Places the English line names that its Hindi line misspells. A place the Hindi leaves out or says another way is no fault; only a
 * word that is nearly, but not quite, its name is.
 */
export function hindiPlaceSlips(line: string, hindi: string): PlaceSlip[] {
  const words = hindiWords(hindi)
  const text = ` ${words.join(' ')} `
  const out: PlaceSlip[] = []
  for (const p of PLACES) {
    if (!p.en.some((n) => new RegExp(`(?<![A-Za-z])${n}(?![A-Za-z])`).test(line))) continue
    const names = p.hi.map((h) => plainHindi(h))
    const near = (name: string) => {
      const size = name.split(' ').length
      const letters = [...name].length
      if (letters < 4) return undefined
      return words.map((_, i) => words.slice(i, i + size)).filter((w) => w.length === size).map((w) => w.join(' '))
        .find((w) => w !== name && w[0] === name[0] && distance(w, name) <= Math.max(1, Math.floor(letters / 5)))
    }
    const has = (name: string) => text.includes(` ${name} `)
    // The long names first: "आंध्र" alone is right, but not when a broken "प्रदेश" follows it.
    const long = names.filter((n) => n.includes(' '))
    const short = names.filter((n) => !n.includes(' '))
    if (long.some(has)) continue
    const hit = long.map(near).find(Boolean) ?? (short.some(has) ? undefined : short.map(near).find(Boolean))
    if (hit) out.push({ wrong: hit, right: p.hi[0] })
  }
  return out
}
