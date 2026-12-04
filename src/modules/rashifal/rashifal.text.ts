import "server-only";
/**
 * Written words for the daily rashifal in English, Hindi (Devanagari) and
 * Hinglish: the labels of the screen and the full "rules" text used when the
 * AI is off, over its daily cap, or fails. Every sentence is chosen from the
 * computed day (rashifal.engine.ts), never invented.
 */
import type { AreaKey, DayCore, DayText, Effect, RLang, RashifalFactor } from "./rashifal.types";

type Tri = Record<RLang, string>;
const T = (en: string, hi: string, hinglish: string): Tri => ({ en, hi, hinglish });
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ""));

/* ---------------- names ---------------- */

const SIGNS: Record<RLang, string[]> = {
  en: ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"],
  hi: ["मेष", "वृषभ", "मिथुन", "कर्क", "सिंह", "कन्या", "तुला", "वृश्चिक", "धनु", "मकर", "कुंभ", "मीन"],
  hinglish: ["Mesh", "Vrishabh", "Mithun", "Kark", "Simha", "Kanya", "Tula", "Vrishchik", "Dhanu", "Makar", "Kumbh", "Meen"],
};
const NAK_EN = [
  "Ashwini", "Bharani", "Krittika", "Rohini", "Mrigashira", "Ardra", "Punarvasu", "Pushya", "Ashlesha",
  "Magha", "Purva Phalguni", "Uttara Phalguni", "Hasta", "Chitra", "Swati", "Vishakha", "Anuradha", "Jyeshtha",
  "Mula", "Purva Ashadha", "Uttara Ashadha", "Shravana", "Dhanishta", "Shatabhisha", "Purva Bhadrapada", "Uttara Bhadrapada", "Revati",
];
const NAK_HI = [
  "अश्विनी", "भरणी", "कृत्तिका", "रोहिणी", "मृगशिरा", "आर्द्रा", "पुनर्वसु", "पुष्य", "आश्लेषा",
  "मघा", "पूर्वा फाल्गुनी", "उत्तरा फाल्गुनी", "हस्त", "चित्रा", "स्वाति", "विशाखा", "अनुराधा", "ज्येष्ठा",
  "मूल", "पूर्वाषाढ़ा", "उत्तराषाढ़ा", "श्रवण", "धनिष्ठा", "शतभिषा", "पूर्वा भाद्रपद", "उत्तरा भाद्रपद", "रेवती",
];
const PLANETS: Record<string, Tri> = {
  Sun: T("Sun", "सूर्य", "Surya"), Moon: T("Moon", "चंद्र", "Chandra"), Mars: T("Mars", "मंगल", "Mangal"), Mercury: T("Mercury", "बुध", "Budh"),
  Jupiter: T("Jupiter", "गुरु", "Guru"), Venus: T("Venus", "शुक्र", "Shukra"), Saturn: T("Saturn", "शनि", "Shani"), Rahu: T("Rahu", "राहु", "Rahu"), Ketu: T("Ketu", "केतु", "Ketu"),
};
const TARA: Record<RLang, string[]> = {
  en: ["Janma", "Sampat", "Vipat", "Kshema", "Pratyari", "Sadhaka", "Naidhana", "Mitra", "Param Mitra"],
  hi: ["जन्म", "संपत", "विपत", "क्षेम", "प्रत्यरि", "साधक", "नैधन", "मित्र", "परम मित्र"],
  hinglish: ["Janma", "Sampat", "Vipat", "Kshema", "Pratyari", "Sadhak", "Naidhan", "Mitra", "Param Mitra"],
};

export const signName = (i: number, l: RLang) => SIGNS[l][((i % 12) + 12) % 12];
export const nakName = (i: number, l: RLang) => (l === "hi" ? NAK_HI : NAK_EN)[((i % 27) + 27) % 27];
export const planetName = (p: string, l: RLang) => PLANETS[p]?.[l] ?? p;
const ord = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;
const HI_ORD = ["पहला", "दूसरा", "तीसरा", "चौथा", "पाँचवाँ", "छठा", "सातवाँ", "आठवाँ", "नौवाँ", "दसवाँ", "ग्यारहवाँ", "बारहवाँ"];
const houseOf = (n: number, l: RLang) => (l === "en" ? `${ord(n)} house` : l === "hi" ? `${HI_ORD[n - 1]} भाव` : `${ord(n)} ghar`);
const locale = (l: RLang) => (l === "hi" ? "hi-IN" : "en-IN");
export const monthLabel = (iso: string, l: RLang) => new Date(iso).toLocaleDateString(locale(l), { month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export const AREA_LABEL: Record<AreaKey, Tri> = {
  career: T("Career", "करियर", "Career"), money: T("Money", "धन", "Paisa"), love: T("Love and family", "प्रेम और परिवार", "Pyaar aur parivaar"), health: T("Health and energy", "सेहत और ऊर्जा", "Sehat aur energy"),
};

/* ---------------- lucky (weekday lord) ---------------- */

const LUCKY: { c: Tri; n: number }[] = [
  { c: T("Red", "लाल", "Laal"), n: 1 }, { c: T("White", "सफ़ेद", "Safed"), n: 2 }, { c: T("Coral red", "मूंगिया लाल", "Moongiya laal"), n: 9 },
  { c: T("Green", "हरा", "Hara"), n: 5 }, { c: T("Yellow", "पीला", "Peela"), n: 3 }, { c: T("Pink", "गुलाबी", "Gulabi"), n: 6 }, { c: T("Blue", "नीला", "Neela"), n: 8 },
];
const LORD_INDEX: Record<string, number> = { Sun: 0, Moon: 1, Mars: 2, Mercury: 3, Jupiter: 4, Venus: 5, Saturn: 6 };
export const luckyOf = (c: DayCore, l: RLang) => { const x = LUCKY[LORD_INDEX[c.weekdayLord] ?? 0]; return { colour: x.c[l], number: x.n }; };

/* ---------------- rule text ---------------- */

const MOON_HOUSE: Record<number, Tri> = {
  1: T("The Moon moves over your own Moon sign today. Feelings run stronger, so give yourself some time and keep your plans simple.",
    "आज चंद्रमा आपकी अपनी राशि में है। भावनाएँ तेज़ रहेंगी, इसलिए खुद को समय दें और योजनाएँ सरल रखें।",
    "Aaj Chandrama aapki apni rashi me hai. Feelings thodi tez rahengi, isliye khud ko time dein aur plans simple rakhein."),
  2: T("The Moon is in your 2nd house today: money, family and speech are in focus. Soft words and careful spending help.",
    "आज चंद्रमा आपके दूसरे भाव में है: धन, परिवार और वाणी पर ध्यान रहेगा। मीठी बात और सोच-समझकर खर्च फायदा देंगे।",
    "Aaj Chandrama aapke doosre ghar me hai: paisa, parivaar aur baat-cheet pe focus rahega. Meethi baat aur soch-samajh kar kharcha fayda dega."),
  3: T("The Moon is in your 3rd house today, which gives courage and drive. A good day to make that call, send that message or take a short trip.",
    "आज चंद्रमा तीसरे भाव में है, जो हिम्मत और जोश देता है। ज़रूरी फ़ोन, मैसेज या छोटी यात्रा के लिए अच्छा दिन है।",
    "Aaj Chandrama teesre ghar me hai, jo himmat aur josh deta hai. Zaroori call, message ya chhoti yatra ke liye accha din hai."),
  4: T("The Moon is in your 4th house today: home, mother and peace of mind matter most. Time at home will settle you.",
    "आज चंद्रमा चौथे भाव में है: घर, माँ और मन की शांति सबसे अहम रहेंगे। घर पर बिताया समय सुकून देगा।",
    "Aaj Chandrama chauthe ghar me hai: ghar, maa aur mann ki shanti sabse zaroori rahenge. Ghar pe bitaya time sukoon dega."),
  5: T("The Moon is in your 5th house today, good for study, new ideas and love. Do not take risks with money.",
    "आज चंद्रमा पाँचवें भाव में है, जो पढ़ाई, नए विचारों और प्रेम के लिए अच्छा है। पैसों का जोखिम न लें।",
    "Aaj Chandrama paanchve ghar me hai, jo padhai, naye ideas aur pyaar ke liye accha hai. Paise ka risk na lein."),
  6: T("The Moon is in your 6th house today, which helps you get past pending work and rivals. Finish what is stuck.",
    "आज चंद्रमा छठे भाव में है, जो अटके काम और विरोधियों पर जीत दिलाता है। रुके हुए काम पूरे करें।",
    "Aaj Chandrama chhathe ghar me hai, jo atke kaam aur virodhiyon pe jeet dilata hai. Ruke hue kaam poore karein."),
  7: T("The Moon is in your 7th house today: spouse, partners and deals are in focus. Talks go well if you listen first.",
    "आज चंद्रमा सातवें भाव में है: जीवनसाथी, साझेदार और सौदों पर ध्यान रहेगा। पहले सुनेंगे तो बातचीत अच्छी रहेगी।",
    "Aaj Chandrama saatve ghar me hai: jeevansaathi, partner aur deals pe focus rahega. Pehle sunenge to baat acchi banegi."),
  8: T("Chandrashtama today: the Moon is in your 8th house. Keep big decisions and new starts for another day, and stay calm.",
    "आज चंद्राष्टम है: चंद्रमा आठवें भाव में है। बड़े फ़ैसले और नई शुरुआत किसी और दिन करें, और मन शांत रखें।",
    "Aaj Chandrashtama hai: Chandrama aathve ghar me hai. Bade faisle aur nayi shuruaat kisi aur din karein, aur mann shaant rakhein."),
  9: T("The Moon is in your 9th house today, bringing luck and blessings. Prayer and the advice of elders and teachers will guide you well.",
    "आज चंद्रमा नौवें भाव में है, जो भाग्य और आशीर्वाद देता है। पूजा और बड़ों व गुरु की सलाह काम आएगी।",
    "Aaj Chandrama nauve ghar me hai, jo bhagya aur aashirwad deta hai. Pooja aur bado aur guru ki salah kaam aayegi."),
  10: T("The Moon is in your 10th house today, which lifts work and status. Push the task that matters most.",
    "आज चंद्रमा दसवें भाव में है, जो काम और मान-सम्मान बढ़ाता है। सबसे ज़रूरी काम पर ज़ोर दें।",
    "Aaj Chandrama dasve ghar me hai, jo kaam aur izzat badhata hai. Sabse zaroori kaam pe zor dein."),
  11: T("The Moon is in your 11th house today, one of the best places for gains and wishes. Ask for what you want and meet people.",
    "आज चंद्रमा ग्यारहवें भाव में है, जो लाभ और इच्छाओं के लिए सबसे अच्छे स्थानों में है। जो चाहिए वह माँगें और लोगों से मिलें।",
    "Aaj Chandrama gyarahve ghar me hai, jo laabh aur ichchhaon ke liye sabse acchi jagah hai. Jo chahiye wo maangein aur logon se milein."),
  12: T("The Moon is in your 12th house today: expenses and tiredness may rise. Rest, meditation and charity suit the day.",
    "आज चंद्रमा बारहवें भाव में है: खर्च और थकान बढ़ सकती है। आराम, ध्यान और दान इस दिन के लिए अच्छे हैं।",
    "Aaj Chandrama baarahve ghar me hai: kharcha aur thakaan badh sakti hai. Aaram, dhyan aur daan aaj ke liye acche hain."),
};

const TARA_LINE = {
  good: T("Your tara for today is {tara}, a supportive one.", "आज आपकी तारा {tara} है, जो साथ देती है।", "Aaj aapki tara {tara} hai, jo saath deti hai."),
  caution: T("Today's tara is {tara}, so go a little slower than usual.", "आज की तारा {tara} है, इसलिए थोड़ा धीमे चलें।", "Aaj ki tara {tara} hai, isliye thoda dheere chalein."),
};

const DASHA_THEME: Record<string, Tri> = {
  Sun: T("authority, father and self-respect", "अधिकार, पिता और आत्म-सम्मान", "authority, pita aur self-respect"),
  Moon: T("the mind, mother and emotions", "मन, माँ और भावनाएँ", "mann, maa aur emotions"),
  Mars: T("energy, courage and property", "ऊर्जा, साहस और ज़मीन-जायदाद", "energy, himmat aur property"),
  Mercury: T("learning, business and communication", "पढ़ाई, व्यापार और बातचीत", "padhai, business aur baat-cheet"),
  Jupiter: T("wisdom, growth and family", "ज्ञान, तरक्की और परिवार", "gyaan, tarakki aur parivaar"),
  Venus: T("love, comfort and creativity", "प्रेम, सुख-सुविधा और कला", "pyaar, sukh-suvidha aur creativity"),
  Saturn: T("hard work, patience and steady results", "मेहनत, धैर्य और धीरे-धीरे मिलने वाले फल", "mehnat, dhairya aur dheere-dheere milne wale results"),
  Rahu: T("ambition, new paths and links abroad", "महत्वाकांक्षा, नए रास्ते और विदेश से जुड़ी बातें", "bade sapne, naye raaste aur videsh se jude kaam"),
  Ketu: T("detachment, intuition and spiritual growth", "वैराग्य, अंतर्ज्ञान और आध्यात्मिक उन्नति", "vairagya, intuition aur spiritual growth"),
};
const DASHA_LINE = T("Your {md} mahadasha ({ad} antardasha) keeps the focus on {theme}.", "आपकी {md} महादशा ({ad} अंतर्दशा) में ध्यान {theme} पर रहता है।", "Aapki {md} mahadasha ({ad} antardasha) me focus {theme} pe rehta hai.");

function shaniLine(c: DayCore, l: RLang): string | null {
  const s = c.sadeSati;
  if (s.kind === "sade_sati" && s.phase === "peak") return T("Shani's Sade Sati is at its peak phase, so steady effort and patience work best.", "शनि की साढ़ेसाती का चरम चरण चल रहा है, इसलिए लगातार मेहनत और धैर्य सबसे अच्छे रहेंगे।", "Shani ki Sade Sati ka peak charan chal raha hai, isliye lagatar mehnat aur dhairya sabse acche rahenge.")[l];
  if (s.kind === "sade_sati") {
    const ph = s.phase === "rising" ? T("first", "पहला", "pehla") : T("last", "अंतिम", "aakhri");
    return fill(T("Shani's Sade Sati is running ({phase} phase): keep discipline and avoid shortcuts.", "शनि की साढ़ेसाती ({phase} चरण) चल रही है: अनुशासन रखें और शॉर्टकट से बचें।", "Shani ki Sade Sati ({phase} charan) chal rahi hai: discipline rakhein aur shortcut se bachein.")[l], { phase: ph[l] });
  }
  if (s.kind === "ashtama") return T("Ashtama Shani is running, so look after your health and avoid risks.", "अष्टम शनि चल रहा है, सेहत का ध्यान रखें और जोखिम से बचें।", "Ashtam Shani chal raha hai, sehat ka dhyan rakhein aur risk se bachein.")[l];
  if (s.kind === "kantak") return T("Kantak Shani (4th from the Moon) is running: keep peace at home and be patient.", "कंटक शनि (चंद्र से चौथा) चल रहा है: घर में शांति रखें और धैर्य से काम लें।", "Kantak Shani (Chandra se chautha) chal raha hai: ghar me shanti rakhein aur dhairya se kaam lein.")[l];
  return null;
}

function headlineOf(c: DayCore, l: RLang): string {
  if (c.chandrashtama) return T("Chandrashtama today. Keep big decisions for later.", "आज चंद्राष्टम है। बड़े फ़ैसले बाद में लें।", "Aaj Chandrashtama hai, bade faisle baad me lein.")[l];
  if (c.score >= 8) return T("A strong day. Act on your plans.", "मज़बूत दिन है। अपनी योजनाओं पर काम करें।", "Badhiya din hai, apne plans pe kaam karein.")[l];
  if (c.sadeSati.kind === "sade_sati" && c.sadeSati.phase === "peak") return T("Go slow and stay patient today.", "आज धीरे चलें और धैर्य रखें।", "Aaj dheere chalein aur dhairya rakhein.")[l];
  if (c.score <= 4) return T("A slower day. Rest and avoid arguments.", "धीमा दिन है। आराम करें, बहस से बचें।", "Thoda slow din hai, aaram karein aur bahas se bachein.")[l];
  if (c.score >= 6) return T("A good day for steady progress.", "लगातार तरक्की का अच्छा दिन।", "Lagatar progress ka accha din.")[l];
  return T("A balanced day. Keep plans simple.", "संतुलित दिन है। योजनाएँ सरल रखें।", "Balanced din hai, plans simple rakhein.")[l];
}

const AREA_TEXT: Record<AreaKey, { high: Tri; mid: Tri; low: Tri }> = {
  career: {
    high: T("Work moves well. Take the lead on something important.", "काम अच्छा चलेगा। किसी ज़रूरी काम में आगे बढ़कर पहल करें।", "Kaam accha chalega. Kisi zaroori kaam me aage badh kar pehal karein."),
    mid: T("A normal day at work. Stick to your list and finish one thing fully.", "काम में सामान्य दिन। अपनी सूची पर टिके रहें और एक काम पूरा करें।", "Kaam me normal din. Apni list pe tike rahein aur ek kaam poora karein."),
    low: T("Work may feel slow. Check details twice and avoid clashes with seniors.", "काम धीमा लग सकता है। बातें दोबारा जाँचें और सीनियर से टकराव न करें।", "Kaam slow lag sakta hai. Details dobara check karein aur seniors se takraav na karein."),
  },
  money: {
    high: T("A good day for gains. Collect dues or plan a sound purchase.", "लाभ का अच्छा दिन। रुका पैसा वसूलें या सोच-समझकर खरीदारी करें।", "Laabh ka accha din. Ruka paisa wapas lein ya soch-samajh kar kharidari karein."),
    mid: T("Money stays steady. Stick to your budget.", "पैसा स्थिर रहेगा। बजट पर टिके रहें।", "Paisa stable rahega. Budget pe tike rahein."),
    low: T("Spending may rise. Avoid lending and quick money decisions.", "खर्च बढ़ सकता है। उधार देने और जल्दबाज़ी के फ़ैसलों से बचें।", "Kharcha badh sakta hai. Udhaar dene aur jaldbaazi ke faislon se bachein."),
  },
  love: {
    high: T("A warm day for love and family. Plan some time together.", "प्रेम और परिवार के लिए अच्छा दिन। साथ समय बिताएँ।", "Pyaar aur parivaar ke liye accha din. Saath me time bitayein."),
    mid: T("Relationships stay calm. A kind word goes a long way.", "रिश्ते शांत रहेंगे। एक प्यारी बात बहुत असर करेगी।", "Rishte shaant rahenge. Ek pyaari baat bahut asar karegi."),
    low: T("Moods can clash. Listen more and do not argue over small things.", "मूड टकरा सकते हैं। ज़्यादा सुनें और छोटी बातों पर बहस न करें।", "Mood takra sakte hain. Zyada sunein aur chhoti baaton pe bahas na karein."),
  },
  health: {
    high: T("Energy is good. A walk or some exercise will lift you further.", "ऊर्जा अच्छी है। सैर या व्यायाम से और ताज़गी मिलेगी।", "Energy acchi hai. Walk ya exercise se aur fresh feel karenge."),
    mid: T("Energy is average. Eat on time and sleep well.", "ऊर्जा सामान्य है। समय पर खाएँ और अच्छी नींद लें।", "Energy normal hai. Time pe khana khayein aur acchi neend lein."),
    low: T("You may feel tired. Rest well and do not push your body too hard.", "थकान हो सकती है। अच्छा आराम करें और शरीर पर ज़्यादा ज़ोर न डालें।", "Thakaan ho sakti hai. Accha aaram karein aur body pe zyada zor na daalein."),
  },
};

const DO_AVOID: Record<number, [Tri, Tri]> = {
  1: [T("Start a personal plan", "अपनी कोई योजना शुरू करें", "Apna koi plan shuru karein"), T("Overthinking", "ज़्यादा सोचना", "Zyada sochna")],
  2: [T("Save money, give family time", "बचत करें, परिवार को समय दें", "Bachat karein, family ko time dein"), T("Harsh words", "कड़वी बात", "Kadvi baat")],
  3: [T("Take a bold step", "हिम्मत वाला कदम उठाएँ", "Himmat wala kadam uthayein"), T("Laziness", "आलस", "Aalas")],
  4: [T("Home tasks, call your mother", "घर के काम, माँ से बात", "Ghar ke kaam, maa se baat"), T("Rushed property deals", "जल्दबाज़ी में प्रॉपर्टी सौदा", "Jaldi me property deal")],
  5: [T("Study and creative work", "पढ़ाई और रचनात्मक काम", "Padhai aur creative kaam"), T("Speculation and betting", "सट्टा और जोखिम वाला निवेश", "Satta aur risky invest")],
  6: [T("Clear pending work", "अटके काम निपटाएँ", "Atke kaam nipta dein"), T("Lending money", "उधार देना", "Udhaar dena")],
  7: [T("Meetings and partnerships", "मीटिंग और साझेदारी", "Meeting aur partnership"), T("Ego clashes", "अहंकार की टकराहट", "Ego ki ladai")],
  8: [T("Prayer and rest", "पूजा और आराम", "Pooja aur aaram"), T("Big decisions, risky travel", "बड़े फ़ैसले, जोखिम वाली यात्रा", "Bade faisle, risky travel")],
  9: [T("Pooja, elders' blessings", "पूजा, बड़ों का आशीर्वाद", "Pooja, bado ka aashirwad"), T("Skipping duties", "ज़िम्मेदारी टालना", "Zimmedari taalna")],
  10: [T("Push your career, meet seniors", "करियर पर ज़ोर, सीनियर से मिलें", "Career pe focus, seniors se milein"), T("Shortcuts", "शॉर्टकट", "Shortcut")],
  11: [T("Meet people, ask for gains", "लोगों से मिलें, लाभ की बात करें", "Logon se milein, profit ki baat karein"), T("Overspending on fun", "मौज में ज़्यादा खर्च", "Masti me zyada kharcha")],
  12: [T("Meditation and charity", "ध्यान और दान", "Dhyan aur daan"), T("Impulsive spending", "बिना सोचे खर्च", "Bina soche kharcha")],
};

const REMEDY: Record<string, Tri> = {
  Sun: T("Offer water to the rising Sun and chant \"Om Suryaya Namah\" 11 times.", "उगते सूर्य को जल दें और 11 बार \"ॐ सूर्याय नमः\" जपें।", "Ugte Surya ko jal dein aur 11 baar \"Om Suryaya Namah\" japein."),
  Moon: T("Chant \"Om Som Somaya Namah\" 11 times and take your mother's blessings.", "11 बार \"ॐ सों सोमाय नमः\" जपें और माँ का आशीर्वाद लें।", "11 baar \"Om Som Somaya Namah\" japein aur maa ka aashirwad lein."),
  Mars: T("Read the Hanuman Chalisa once and keep your temper cool.", "एक बार हनुमान चालीसा पढ़ें और गुस्से पर काबू रखें।", "Ek baar Hanuman Chalisa padhein aur gussa kaabu me rakhein."),
  Mercury: T("Feed green grass to a cow or chant \"Om Budhaya Namah\" 11 times.", "गाय को हरी घास खिलाएँ या 11 बार \"ॐ बुधाय नमः\" जपें।", "Gaay ko hari ghaas khilayein ya 11 baar \"Om Budhaya Namah\" japein."),
  Jupiter: T("Chant \"Om Gurave Namah\" 11 times and respect your teachers and elders.", "11 बार \"ॐ गुरवे नमः\" जपें और गुरु व बड़ों का सम्मान करें।", "11 baar \"Om Gurave Namah\" japein aur guru aur bado ka samman karein."),
  Venus: T("Chant \"Om Shukraya Namah\" 11 times and keep your space clean and fresh.", "11 बार \"ॐ शुक्राय नमः\" जपें और अपनी जगह साफ़ और सुंदर रखें।", "11 baar \"Om Shukraya Namah\" japein aur apni jagah saaf aur sundar rakhein."),
  Saturn: T("Light a mustard-oil lamp in the evening and chant \"Om Sham Shanaishcharaya Namah\" 11 times.", "शाम को सरसों के तेल का दीया जलाएँ और 11 बार \"ॐ शं शनैश्चराय नमः\" जपें।", "Shaam ko sarson ke tel ka diya jalayein aur 11 baar \"Om Sham Shanaishcharaya Namah\" japein."),
  Rahu: T("Feed birds and chant \"Om Raam Rahave Namah\" 11 times.", "पक्षियों को दाना डालें और 11 बार \"ॐ रां राहवे नमः\" जपें।", "Panchhiyon ko daana daalein aur 11 baar \"Om Raam Rahave Namah\" japein."),
  Ketu: T("Offer durva grass to Lord Ganesha and chant \"Om Kem Ketave Namah\" 11 times.", "गणेश जी को दूर्वा चढ़ाएँ और 11 बार \"ॐ कें केतवे नमः\" जपें।", "Ganesh ji ko durva chadhayein aur 11 baar \"Om Kem Ketave Namah\" japein."),
  Shiva: T("Offer water to a Shivling and chant \"Om Namah Shivaya\" 108 times.", "शिवलिंग पर जल चढ़ाएँ और 108 बार \"ॐ नमः शिवाय\" जपें।", "Shivling pe jal chadhayein aur 108 baar \"Om Namah Shivaya\" japein."),
};

/** Which remedy fits the day: Chandrashtama → Shiva; Shani running → Shani; a troubled dasha lord → that lord; else the weekday lord. */
export function remedyLord(c: DayCore): string {
  if (c.chandrashtama) return "Shiva";
  if (c.sadeSati.kind) return "Saturn";
  if (c.md && c.dashaEffect === "caution") return c.md;
  return c.weekdayLord;
}

const level = (n: number) => (n >= 4 ? "high" : n <= 2 ? "low" : "mid") as "high" | "mid" | "low";

/** The full day in written words (no AI). */
export function rulesText(c: DayCore, l: RLang): DayText {
  const parts = [MOON_HOUSE[c.house][l]];
  if (c.tara !== null && c.taraEffect && c.taraEffect !== "neutral") parts.push(fill(TARA_LINE[c.taraEffect][l], { tara: TARA[l][c.tara] }));
  const sh = shaniLine(c, l);
  if (sh) parts.push(sh);
  if (c.md) parts.push(fill(DASHA_LINE[l], { md: planetName(c.md, l), ad: planetName(c.ad ?? c.md, l), theme: DASHA_THEME[c.md]?.[l] ?? "" }));
  const [d, a] = DO_AVOID[c.house];
  return {
    headline: headlineOf(c, l),
    summary: parts.join(" "),
    areas: { career: AREA_TEXT.career[level(c.areas.career)][l], money: AREA_TEXT.money[level(c.areas.money)][l], love: AREA_TEXT.love[level(c.areas.love)][l], health: AREA_TEXT.health[level(c.areas.health)][l] },
    do: d[l], avoid: a[l],
    remedy: REMEDY[remedyLord(c)][l],
  };
}

/* ---------------- "why this score" ---------------- */

const EFFECT_NOTE: Record<Effect, Tri> = {
  good: T("Supportive for you now.", "अभी आपके लिए सहायक।", "Abhi aapke liye madadgaar."),
  neutral: T("Mixed results for now.", "अभी मिले-जुले फल।", "Abhi mile-jule results."),
  caution: T("Needs some care now.", "अभी थोड़ी सावधानी चाहिए।", "Abhi thodi savdhani chahiye."),
};

function shaniShort(c: DayCore, l: RLang): string {
  const s = c.sadeSati;
  if (s.kind === "sade_sati") return (s.phase === "rising" ? T("Sade Sati, first phase", "साढ़ेसाती, पहला चरण", "Sade Sati, pehla charan") : s.phase === "peak" ? T("Sade Sati, peak phase", "साढ़ेसाती, चरम चरण", "Sade Sati, peak charan") : T("Sade Sati, last phase", "साढ़ेसाती, अंतिम चरण", "Sade Sati, aakhri charan"))[l];
  if (s.kind === "ashtama") return T("Ashtama Shani", "अष्टम शनि", "Ashtam Shani")[l];
  if (s.kind === "kantak") return T("Kantak Shani", "कंटक शनि", "Kantak Shani")[l];
  return T("No Sade Sati or Dhaiya", "साढ़ेसाती या ढैया नहीं", "Sade Sati ya Dhaiya nahi")[l];
}

export function factorsOf(c: DayCore, l: RLang, dasha: { mdEnd: string; adEnd: string } | null): RashifalFactor[] {
  const out: RashifalFactor[] = [];
  out.push({
    key: "moon", effect: c.moonEffect,
    title: T("Today's Moon (Chandra gochar)", "आज का चंद्र गोचर", "Aaj ka Chandra gochar")[l],
    value: fill(T("{h} from your Moon", "आपके चंद्र से {h}", "Aapke Chandra se {h}")[l], { h: houseOf(c.house, l) }),
    note: fill(T("The Moon is in {sign}, {nak} nakshatra.", "चंद्रमा {sign} राशि, {nak} नक्षत्र में है।", "Chandrama {sign} rashi, {nak} nakshatra me hai.")[l], { sign: signName(c.transitSign, l), nak: nakName(c.transitNak, l) }),
  });
  if (c.tara !== null && c.nak !== null && c.taraEffect) {
    out.push({
      key: "tara", effect: c.taraEffect,
      title: T("Tara bala", "तारा बल", "Tara bala")[l],
      value: TARA[l][c.tara],
      note: fill(T("Counted from your birth nakshatra {nak}.", "आपके जन्म नक्षत्र {nak} से गिना गया।", "Aapke janam nakshatra {nak} se gina gaya.")[l], { nak: nakName(c.nak, l) }),
    });
  }
  const sat = c.slow.find((s) => s.planet === "Saturn");
  const s = c.sadeSati;
  out.push({
    key: "shani", effect: s.kind === "sade_sati" && s.phase === "peak" ? "caution" : s.kind ? "neutral" : "good",
    title: T("Shani", "शनि", "Shani")[l],
    value: shaniShort(c, l),
    note: sat ? fill(T("Saturn is in {sign}, {h} from your Moon.", "शनि {sign} राशि में, आपके चंद्र से {h}।", "Shani {sign} rashi me, aapke Chandra se {h}.")[l], { sign: signName(sat.sign, l), h: houseOf(sat.house, l) }) : "",
  });
  const jup = c.slow.find((x) => x.planet === "Jupiter");
  if (jup) {
    out.push({
      key: "guru", effect: jup.effect,
      title: T("Guru (Jupiter)", "गुरु", "Guru")[l],
      value: fill(T("{h} from your Moon", "आपके चंद्र से {h}", "Aapke Chandra se {h}")[l], { h: houseOf(jup.house, l) }),
      note: EFFECT_NOTE[jup.effect][l],
    });
  }
  if (c.md && dasha) {
    out.push({
      key: "dasha", effect: c.dashaEffect ?? "neutral",
      title: T("Dasha", "दशा", "Dasha")[l],
      value: `${planetName(c.md, l)} / ${planetName(c.ad ?? c.md, l)}`,
      note: fill(T("Mahadasha till {md}, antardasha till {ad}.", "महादशा {md} तक, अंतर्दशा {ad} तक।", "Mahadasha {md} tak, antardasha {ad} tak.")[l], { md: monthLabel(dasha.mdEnd, l), ad: monthLabel(dasha.adEnd, l) }),
    });
  }
  return out;
}

export const pushTitle = (template: string, c: { score: number; sign: number }, l: RLang) => fill(template, { score: c.score, sign: signName(c.sign, l) });
