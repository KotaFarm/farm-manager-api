/*
 * Hindi names for common crops, so a crop added in English gets its Hindi
 * name at once, offline and free (Gagan, Dec 2026: "when I add a new crop in
 * English it should automatically also store the Hindi name"). Crops not
 * listed here are asked of Claude when the farm has the form helper on
 * (`AssistService.cropHindi`). Keys are lower case; English and common
 * transliterations both work. Add a crop here rather than waiting for Claude.
 */
const HINDI: Record<string, string> = {
  // Vegetables
  tomato: 'टमाटर', tamatar: 'टमाटर', 'cherry tomato': 'चेरी टमाटर',
  potato: 'आलू', aloo: 'आलू', 'sweet potato': 'शकरकंद', shakarkand: 'शकरकंद',
  onion: 'प्याज़', pyaz: 'प्याज़', 'spring onion': 'हरा प्याज़', 'green onion': 'हरा प्याज़',
  garlic: 'लहसुन', lehsun: 'लहसुन', ginger: 'अदरक', adrak: 'अदरक', turmeric: 'हल्दी', haldi: 'हल्दी',
  carrot: 'गाजर', gajar: 'गाजर', radish: 'मूली', mooli: 'मूली', beetroot: 'चुकंदर', beet: 'चुकंदर', chukandar: 'चुकंदर',
  turnip: 'शलजम', shalgam: 'शलजम',
  cauliflower: 'फूल गोभी', 'phool gobhi': 'फूल गोभी', cabbage: 'पत्ता गोभी', 'patta gobhi': 'पत्ता गोभी',
  'red cabbage': 'लाल पत्ता गोभी', broccoli: 'ब्रोकली', 'knol khol': 'गांठ गोभी', kohlrabi: 'गांठ गोभी',
  brinjal: 'बैंगन', eggplant: 'बैंगन', baingan: 'बैंगन',
  okra: 'भिंडी', bhindi: 'भिंडी', 'lady finger': 'भिंडी', ladyfinger: 'भिंडी',
  capsicum: 'शिमला मिर्च', 'bell pepper': 'शिमला मिर्च', 'green pepper': 'शिमला मिर्च', 'shimla mirch': 'शिमला मिर्च',
  chilli: 'मिर्च', chili: 'मिर्च', 'green chilli': 'हरी मिर्च', 'green chili': 'हरी मिर्च', 'red chilli': 'लाल मिर्च', mirchi: 'मिर्च',
  cucumber: 'खीरा', kheera: 'खीरा', pumpkin: 'कद्दू', kaddu: 'कद्दू', 'red pumpkin': 'कद्दू',
  'bottle gourd': 'लौकी', lauki: 'लौकी', 'bitter gourd': 'करेला', karela: 'करेला',
  'ridge gourd': 'तोरई', tori: 'तोरई', turai: 'तोरई', 'sponge gourd': 'नेनुआ', gilki: 'गिलकी',
  'ash gourd': 'पेठा', 'snake gourd': 'चिचिंडा', 'pointed gourd': 'परवल', parwal: 'परवल',
  'ivy gourd': 'कुंदरू', tinda: 'टिंडा', 'round gourd': 'टिंडा',
  'green peas': 'मटर', peas: 'मटर', pea: 'मटर', matar: 'मटर',
  beans: 'बीन्स', 'french beans': 'फ्रेंच बीन्स', 'cluster beans': 'ग्वार फली', guar: 'ग्वार', 'broad beans': 'सेम', sem: 'सेम',
  cowpea: 'लोबिया', lobia: 'लोबिया', 'drumstick': 'सहजन', moringa: 'सहजन',
  corn: 'मक्का', maize: 'मक्का', 'sweet corn': 'स्वीट कॉर्न', 'baby corn': 'बेबी कॉर्न',
  mushroom: 'मशरूम', lettuce: 'सलाद पत्ता', zucchini: 'ज़ुकीनी', 'yam': 'जिमीकंद', 'colocasia': 'अरबी', arbi: 'अरबी',
  // Leafy greens and herbs
  spinach: 'पालक', palak: 'पालक', 'wild spinach': 'बथुआ', bathua: 'बथुआ',
  methi: 'मेथी', 'methi leaves': 'मेथी', fenugreek: 'मेथी', 'fenugreek leaves': 'मेथी', 'methi seeds': 'मेथी दाना', 'fenugreek seeds': 'मेथी दाना',
  coriander: 'धनिया', dhaniya: 'धनिया', 'coriander leaves': 'हरा धनिया', cilantro: 'धनिया', 'coriander seeds': 'धनिया बीज',
  mint: 'पुदीना', pudina: 'पुदीना', tulsi: 'तुलसी', 'holy basil': 'तुलसी', basil: 'तुलसी',
  'mustard greens': 'सरसों का साग', sarson: 'सरसों', mustard: 'सरसों', 'amaranth': 'चौलाई', chaulai: 'चौलाई',
  dill: 'सोआ', 'curry leaves': 'कड़ी पत्ता', 'lemongrass': 'लेमन ग्रास', 'aloe vera': 'एलोवेरा',
  // Grains, pulses, oilseeds, spices
  wheat: 'गेहूँ', gehun: 'गेहूँ', rice: 'चावल', paddy: 'धान', millet: 'बाजरा', bajra: 'बाजरा', 'pearl millet': 'बाजरा',
  jowar: 'ज्वार', sorghum: 'ज्वार', ragi: 'रागी', 'finger millet': 'रागी', barley: 'जौ',
  chana: 'चना', chickpea: 'चना', gram: 'चना', 'urad dal': 'उड़द', urad: 'उड़द', 'black gram': 'उड़द',
  moong: 'मूंग', 'green gram': 'मूंग', arhar: 'अरहर', 'pigeon pea': 'अरहर', toor: 'अरहर', masoor: 'मसूर', lentil: 'मसूर',
  soybean: 'सोयाबीन', peanuts: 'मूंगफली', peanut: 'मूंगफली', groundnut: 'मूंगफली',
  sesame: 'तिल', til: 'तिल', flaxseed: 'अलसी', alsi: 'अलसी', sunflower: 'सूरजमुखी',
  cumin: 'जीरा', jeera: 'जीरा', fennel: 'सौंफ', saunf: 'सौंफ', ajwain: 'अजवाइन', carom: 'अजवाइन',
  // Fruit
  guava: 'अमरूद', amrood: 'अमरूद', pomegranate: 'अनार', anar: 'अनार', amla: 'आंवला', 'indian gooseberry': 'आंवला',
  mango: 'आम', aam: 'आम', banana: 'केला', kela: 'केला', papaya: 'पपीता', papita: 'पपीता',
  lemon: 'नींबू', lime: 'नींबू', nimbu: 'नींबू', orange: 'संतरा', santra: 'संतरा', 'sweet lime': 'मौसमी', mosambi: 'मौसमी',
  watermelon: 'तरबूज़', tarbooj: 'तरबूज़', muskmelon: 'खरबूजा', kharbuja: 'खरबूजा', melon: 'खरबूजा',
  jamun: 'जामुन', ber: 'बेर', jujube: 'बेर', 'custard apple': 'सीताफल', sitaphal: 'सीताफल', chikoo: 'चीकू', sapota: 'चीकू',
  jackfruit: 'कटहल', kathal: 'कटहल', grapes: 'अंगूर', grape: 'अंगूर', strawberry: 'स्ट्रॉबेरी', fig: 'अंजीर', anjeer: 'अंजीर',
  'bael': 'बेल', 'wood apple': 'बेल', coconut: 'नारियल', apple: 'सेब', 'dragon fruit': 'ड्रैगन फ्रूट', mulberry: 'शहतूत',
  // Trees and fodder
  neem: 'नीम', sheesham: 'शीशम', 'indian rosewood': 'शीशम', karanj: 'करंज', pongamia: 'करंज', bamboo: 'बांस',
  peepal: 'पीपल', banyan: 'बरगद', teak: 'सागौन', 'napier grass': 'नेपियर घास', 'elephant grass': 'नेपियर घास',
  berseem: 'बरसीम', lucerne: 'रिजका', alfalfa: 'रिजका',
};

/**
 * The Hindi name for an English crop name, or null when it isn't listed.
 * Case and extra spaces don't matter, and a plural ("Tomatoes") finds the
 * singular.
 */
export function hindiCropName(name: string): string | null {
  const key = name.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!key) return null;
  const forms = [key, key.replace(/es$/, ''), key.replace(/s$/, '')];
  for (const f of forms) if (Object.prototype.hasOwnProperty.call(HINDI, f)) return HINDI[f];
  return null;
}
