import "server-only";
/**
 * The fixed Swapna Shastra rules, written here and never left to the AI:
 *   - when a dream's fruit is said to show, from the part of the night it
 *     was seen (the traditional prahar rule: the later in the night, the
 *     sooner; a day-time dream carries little weight);
 *   - what to do after a good or a troubling dream (the traditional
 *     etiquette: do not sleep again after a good one and keep it to
 *     yourself; after a troubling one wash the face, take the name of your
 *     deity, and telling it to a Tulsi plant is said to calm it).
 */
import type { DreamPhal, DreamWhen } from "./dream.model";

export type DLang = "en" | "hi" | "hinglish";
type Tri = Record<DLang, string>;
const T = (en: string, hi: string, hinglish: string): Tri => ({ en, hi, hinglish });

/** Language of the dream text: Devanagari → hi, many Hinglish words → hinglish, else en. */
export function langOf(text: string, fallback: DLang): DLang {
  const dev = (text.match(/[\u0900-\u097F]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  if (dev > latin) return "hi";
  const hn = (text.toLowerCase().match(/\b(maine|mujhe|mera|meri|mere|sapne|sapna|dekha|dekhi|tha|thi|the|hai|hain|aur|ki|ka|ke|mein|me|ko|se|raha|rahi|gaya|gayi|kya|nahi|bahut|wala|wali|hua|hui|apne|apni|ghar|paani|saanp)\b/g) ?? []).length;
  if (latin && hn >= 3) return "hinglish";
  return latin ? "en" : fallback;
}

export const WHEN_LABEL: Record<DreamWhen, Tri> = {
  early_night: T("Early night (before 12)", "रात का पहला पहर (12 से पहले)", "Raat ka pehla pehar (12 se pehle)"),
  midnight: T("Middle of the night (12 to 3)", "आधी रात (12 से 3)", "Aadhi raat (12 se 3)"),
  dawn: T("Before sunrise (3 to dawn)", "भोर (3 बजे से सूर्योदय)", "Bhor (3 baje se suryoday)"),
  day: T("Day-time nap", "दिन की नींद", "Din ki neend"),
  unknown: T("Not sure", "पता नहीं", "Pata nahi"),
};

const TIMING: Record<DreamWhen, Tri> = {
  early_night: T(
    "Swapna Shastra says a dream of the first part of the night gives its fruit slowly, often within about a year. Its message is a long-term one.",
    "स्वप्न शास्त्र के अनुसार रात के पहले पहर का सपना धीरे फल देता है, अक्सर लगभग एक वर्ष के भीतर। इसका संदेश लंबे समय का है।",
    "Swapna Shastra ke anusaar raat ke pehle pehar ka sapna dheere phal deta hai, aksar lagbhag ek saal ke andar. Iska sandesh lambe samay ka hai."),
  midnight: T(
    "A dream of the middle of the night is said to show its fruit in a few months, roughly three to eight. Watch for its theme in the coming season.",
    "आधी रात का सपना कुछ महीनों में, लगभग तीन से आठ महीने में फल देता माना जाता है। आने वाले समय में इसके विषय पर ध्यान रखें।",
    "Aadhi raat ka sapna kuch mahino me, lagbhag teen se aath mahine me phal deta maana jaata hai. Aane wale samay me iske vishay pe dhyan rakhein."),
  dawn: T(
    "A dream seen before sunrise, in Brahma muhurta, is held to be the most meaningful and is said to show its fruit soon, often within a month.",
    "सूर्योदय से पहले, ब्रह्म मुहूर्त का सपना सबसे सार्थक माना जाता है और जल्दी, अक्सर एक महीने के भीतर फल देता है।",
    "Suryoday se pehle, Brahma muhurta ka sapna sabse arthpurn maana jaata hai aur jaldi, aksar ek mahine ke andar phal deta hai."),
  day: T(
    "Swapna Shastra gives little weight to day-time dreams; they mostly reflect the day's thoughts. Read this one as a mirror of your mind more than a sign.",
    "स्वप्न शास्त्र दिन के सपनों को कम महत्व देता है; ये ज़्यादातर दिन के विचारों की झलक होते हैं। इसे संकेत से ज़्यादा मन का आईना समझें।",
    "Swapna Shastra din ke sapno ko kam mahatva deta hai; ye zyadatar din ke vicharon ki jhalak hote hain. Ise sanket se zyada mann ka aaina samjhein."),
  unknown: T(
    "In Swapna Shastra the time matters: dreams near sunrise show their fruit soonest, those of the early night the slowest. Next time, note when you woke.",
    "स्वप्न शास्त्र में समय का महत्व है: भोर के सपने सबसे जल्दी और रात के पहले पहर के सबसे देर से फल देते हैं। अगली बार उठने का समय याद रखें।",
    "Swapna Shastra me samay ka mahatva hai: bhor ke sapne sabse jaldi aur raat ke pehle pehar ke sabse der se phal dete hain. Agli baar uthne ka time yaad rakhein."),
};

const AFTER: Record<DreamPhal, Tri[]> = {
  shubh: [
    T("Do not go back to sleep after a good dream; get up and begin the day.", "शुभ सपने के बाद दोबारा न सोएँ; उठकर दिन शुरू करें।", "Shubh sapne ke baad dobara na soyein; uthkar din shuru karein."),
    T("Keep it to yourself for now; a good dream is said to lose its fruit when told around.", "इसे अभी अपने तक रखें; शुभ सपना सबको बताने से उसका फल कम माना जाता है।", "Ise abhi apne tak rakhein; shubh sapna sabko batane se uska phal kam maana jaata hai."),
    T("In the morning, thank your Ishta Dev with a lamp or a short prayer.", "सुबह दीया जलाकर या छोटी प्रार्थना से अपने इष्ट देव को धन्यवाद दें।", "Subah diya jalakar ya chhoti prarthna se apne Ishta Dev ko dhanyavaad dein."),
  ],
  mishrit: [
    T("Wash your face with cool water when you wake and take your Ishta Dev's name.", "उठकर ठंडे पानी से मुँह धोएँ और इष्ट देव का नाम लें।", "Uthkar thande paani se munh dhoyein aur Ishta Dev ka naam lein."),
    T("Share it only with someone you trust, like a guru or an elder.", "इसे केवल किसी भरोसेमंद, जैसे गुरु या बड़े को बताएँ।", "Ise sirf kisi bharosemand, jaise guru ya bade ko batayein."),
  ],
  savdhani: [
    T("When you wake, wash your face with cool water and take your Ishta Dev's name.", "उठते ही ठंडे पानी से मुँह धोएँ और इष्ट देव का नाम लें।", "Uthte hi thande paani se munh dhoyein aur Ishta Dev ka naam lein."),
    T("Tradition says telling such a dream to a Tulsi plant, or going back to sleep after it, takes away its effect.", "परंपरा कहती है कि ऐसा सपना तुलसी को कह देने से, या उसके बाद फिर सो जाने से उसका असर चला जाता है।", "Parampara kehti hai ki aisa sapna Tulsi ko keh dene se, ya uske baad phir so jaane se uska asar chala jaata hai."),
    T("Do not worry: a troubling dream is a call for care, never a fixed future.", "चिंता न करें: ऐसा सपना सावधानी का संकेत है, तय भविष्य नहीं।", "Chinta na karein: aisa sapna savdhani ka sanket hai, tay bhavishya nahi."),
  ],
};

export const PHAL_LABEL: Record<DreamPhal, Tri> = {
  shubh: T("Auspicious dream", "शुभ सपना", "Shubh sapna"),
  mishrit: T("Mixed signs", "मिला-जुला संकेत", "Mila-jula sanket"),
  savdhani: T("A sign to take care", "सावधानी का संकेत", "Savdhani ka sanket"),
};

export const timingOf = (w: DreamWhen, l: DLang) => TIMING[w][l];
export const afterOf = (p: DreamPhal, l: DLang) => AFTER[p].map((x) => x[l]);
export const whenLabel = (w: DreamWhen, l: DLang) => WHEN_LABEL[w][l];
