// Demo scenarios. They inject a transcript + confidence in place of the microphone and then run the
// REAL pipeline (backend understanding, weather, KB match, spoken reply). Later steps in `steps` are
// what the farmer would say next (for example "yes" to a confirmation).
import { Lang, ListenResult } from "./voice";

export interface Demo {
  id: string;
  lang: Lang;
  icon: string;
  title: string;
  hint: string;
  steps: ListenResult[];
  autoOfficer?: boolean; // tap "Talk to an officer" automatically when the noise fallback is offered
  goOffline?: boolean;
}

const say = (transcript: string, confidence: number | null = 0.9): ListenResult => ({ transcript, confidence });
const SILENCE: ListenResult = { transcript: "", confidence: null, silence: true };

export const MAIN_DEMOS: Demo[] = [
  {
    id: "tomato",
    lang: "te",
    icon: "🍅",
    title: "Tomato: brown spots after rain",
    hint: "Telugu. Early blight with rain context.",
    steps: [say("టమాటా ఆకుల మీద గోధుమ రంగు మచ్చలు, చుట్టూ పసుపు రింగులు, వర్షం తర్వాత వచ్చాయి", 0.92)],
  },
  {
    id: "chilli",
    lang: "te",
    icon: "🌶️",
    title: "Chilli: Telugu-English mix",
    hint: "Leaf curl and whitefly. Asks about spraying, so no dose, only a safety line.",
    steps: [say("mirchi pantalo aakulu mudatha padutunnayi, chinna white purugulu unnayi, spray cheyyala?", 0.88)],
  },
  {
    id: "noisy",
    lang: "te",
    icon: "🔊",
    title: "Noisy field: officer escalation",
    hint: "Confidence 0.4, retry, fails again, photo or officer. Escalation shows on /officer.",
    steps: [say("టమాటా ఆకుల మీద మచ్చలు", 0.4), say("టమాటా మచ్చలు", 0.35)],
    autoOfficer: true,
  },
];

export const MORE_DEMOS: Demo[] = [
  {
    id: "english",
    lang: "en",
    icon: "🇮🇳",
    title: "English: tomato after rain",
    hint: "The same flow in English (Indian English voice and speech recognition).",
    steps: [say("my tomato leaves have brown spots with yellow rings after the rain", 0.92)],
  },
  {
    id: "brinjal",
    lang: "hi",
    icon: "🍆",
    title: "Any crop: brinjal (Hindi)",
    hint: "No crop-specific entry, so it gives labelled general advice, still with the safety rules.",
    steps: [say("बैंगन के पत्तों पर भूरे धब्बे हैं और पत्ते पीले पड़ रहे हैं", 0.9)],
  },
  {
    id: "mango",
    lang: "te",
    icon: "🥭",
    title: "Any crop: mango flowers dropping",
    hint: "Telugu. General advice for flower and young-fruit drop.",
    steps: [say("మామిడి పూత రాలిపోతోంది", 0.9)],
  },
  {
    id: "misheard",
    lang: "te",
    icon: "🗣️",
    title: "Misheard: echo back and confirm",
    hint: "Confidence 0.75 gives a confirmation question, the farmer says yes, then one clarifying answer.",
    steps: [say("టమాటా ఆకుల మీద గోధుమ రంగు మచ్చలు", 0.75), say("అవును", 0.95), say("గోధుమ రంగులో రింగులు ఉన్నాయి", 0.95)],
  },
  {
    id: "dialect",
    lang: "te",
    icon: "🧭",
    title: "Dialect word: confirm aloud",
    hint: "An uncertain synonym ('curling') is confirmed before advising.",
    steps: [say("టమాటా ఆకులు ముడుచుకుపోతున్నాయి", 0.9), say("అవును", 0.95)],
  },
  {
    id: "silence",
    lang: "te",
    icon: "🤫",
    title: "Silence: prompt once, then stop",
    hint: "Two silences: 'I am listening', then the mic is shown again.",
    steps: [SILENCE, SILENCE],
  },
  {
    id: "offtopic",
    lang: "te",
    icon: "🏏",
    title: "Off-topic question",
    hint: "Politely says it only helps with crop problems.",
    steps: [say("ఇవాళ క్రికెట్ స్కోరు ఎంత?", 0.9)],
  },
  {
    id: "dose",
    lang: "te",
    icon: "🧪",
    title: "Asks for a pesticide dose",
    hint: "Never gives doses. Says follow the label, wear gloves, offers the officer.",
    steps: [say("టమాటాకు మందు ఎంత కలపాలి, లీటరు నీటికి ఎంత వేయాలి?", 0.9)],
  },
  {
    id: "widespread",
    lang: "hi",
    icon: "🌾",
    title: "Most of the field affected",
    hint: "Hindi. Escalates because the whole field is affected.",
    steps: [say("टमाटर के पत्तों पर धब्बे हैं, पूरे खेत में फैल गए हैं", 0.9)],
  },
  {
    id: "crop",
    lang: "ta",
    icon: "☕",
    title: "Crop I do not know (coffee)",
    hint: "Tamil. Says so kindly and offers the officer.",
    steps: [say("காபி செடி இலைகளில் புள்ளிகள் இருக்கின்றன", 0.9)],
  },
  {
    id: "language",
    lang: "te",
    icon: "🗺️",
    title: "Unsupported language (Kannada)",
    hint: "Offers Telugu, Hindi, Tamil or the officer.",
    steps: [say("ಟೊಮೆಟೊ ಎಲೆಗಳ ಮೇಲೆ ಕಲೆಗಳು ಇವೆ", 0.9)],
  },
  {
    id: "offline",
    lang: "te",
    icon: "📴",
    title: "Weak network: offline queue",
    hint: "Goes offline, saves the request. Switch back online in the footer and the reply is spoken.",
    steps: [say("టమాటా ఆకుల మీద గోధుమ రంగు మచ్చలు, చుట్టూ పసుపు రింగులు, వర్షం తర్వాత వచ్చాయి", 0.92)],
    goOffline: true,
  },
];
