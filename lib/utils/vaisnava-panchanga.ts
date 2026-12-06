/**
 * Astronomical Vaisnava Panchanga & Calendar Engine
 * Computes Sunrise/Sunset, Tithi (at Arunodaya & Sunrise + end time),
 * Paksha, Nakshatra, Vaisnava Masa, Gaurabda, Suddha Ekadashi, and Parana windows
 * for any Timezone + Geographic Location (lat, lon).
 */

export interface VaisnavaLocation {
  id: string;
  city: string;
  region: string;
  country: string;
  lat: number;
  lon: number;
  tzOffsetMinutes: number;
  tzLabel: string;
  ianaTz: string;
}

export interface TimezoneGroup {
  offsetMinutes: number;
  label: string;
}

export const VAISHNAVA_TIMEZONES: TimezoneGroup[] = [
  { offsetMinutes: 330, label: '+05:30 India (IST)' },
  { offsetMinutes: 345, label: '+05:45 Nepal' },
  { offsetMinutes: 360, label: '+06:00 Bangladesh / Dhaka' },
  { offsetMinutes: 0, label: '00:00 UK / London / Lisbon (GMT)' },
  { offsetMinutes: 60, label: '+01:00 Europe (Amsterdam, Berlin, Rome)' },
  { offsetMinutes: 120, label: '+02:00 Eastern Europe / Jerusalem / Cairo' },
  { offsetMinutes: 180, label: '+03:00 Moscow / Nairobi / Riyadh' },
  { offsetMinutes: 240, label: '+04:00 UAE / Dubai / Baku' },
  { offsetMinutes: 420, label: '+07:00 Bangkok / Jakarta / Hanoi' },
  { offsetMinutes: 480, label: '+08:00 Singapore / Perth / Kuala Lumpur' },
  { offsetMinutes: 540, label: '+09:00 Tokyo / Seoul' },
  { offsetMinutes: 600, label: '+10:00 Sydney / Melbourne / Brisbane' },
  { offsetMinutes: 720, label: '+12:00 Auckland / Fiji' },
  { offsetMinutes: -180, label: '-03:00 Buenos Aires / Sao Paulo' },
  { offsetMinutes: -300, label: '-05:00 US East (New York, Toronto, Miami)' },
  { offsetMinutes: -360, label: '-06:00 US Central (Chicago, Dallas, Houston)' },
  { offsetMinutes: -420, label: '-07:00 US Mountain (Denver, Phoenix)' },
  { offsetMinutes: -480, label: '-08:00 US Pacific (Los Angeles, San Francisco)' },
];

export const VAISHNAVA_LOCATIONS: VaisnavaLocation[] = [
  // +05:30 India
  { id: 'pune', city: 'Pune', region: 'Maharashtra', country: 'India', lat: 18.5204, lon: 73.8567, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'mumbai', city: 'Mumbai', region: 'Maharashtra', country: 'India', lat: 19.076, lon: 72.8777, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'vrindavan', city: 'Vrindavan', region: 'U.P.', country: 'India', lat: 27.582, lon: 77.7064, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'mayapur', city: 'Mayapur', region: 'W. Bengal', country: 'India', lat: 23.4232, lon: 88.3881, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'delhi', city: 'New Delhi', region: 'Delhi', country: 'India', lat: 28.6139, lon: 77.209, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'bangalore', city: 'Bangalore', region: 'Karnataka', country: 'India', lat: 12.9716, lon: 77.5946, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'kolkata', city: 'Kolkata', region: 'W. Bengal', country: 'India', lat: 22.5726, lon: 88.3639, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'ahmedabad', city: 'Ahmedabad', region: 'Gujarat', country: 'India', lat: 23.0225, lon: 72.5714, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'hyderabad', city: 'Hyderabad', region: 'Telangana', country: 'India', lat: 17.385, lon: 78.4867, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'chennai', city: 'Chennai', region: 'Tamil Nadu', country: 'India', lat: 13.0827, lon: 80.2707, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'jaipur', city: 'Jaipur', region: 'Rajasthan', country: 'India', lat: 26.9124, lon: 75.7873, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'puri', city: 'Jagannatha Puri', region: 'Odisha', country: 'India', lat: 19.8135, lon: 85.8312, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'guwahati', city: 'Guwahati', region: 'Assam', country: 'India', lat: 26.1445, lon: 91.7362, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'dwarka', city: 'Dwarka', region: 'Gujarat', country: 'India', lat: 22.2442, lon: 68.9685, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'surat', city: 'Surat', region: 'Gujarat', country: 'India', lat: 21.1702, lon: 72.8311, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'bhubaneswar', city: 'Bhubaneswar', region: 'Odisha', country: 'India', lat: 20.2961, lon: 85.8245, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'ujjain', city: 'Ujjain', region: 'M.P.', country: 'India', lat: 23.1765, lon: 75.7885, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  { id: 'chandigarh', city: 'Chandigarh', region: 'Punjab', country: 'India', lat: 30.7333, lon: 76.7794, tzOffsetMinutes: 330, tzLabel: '+05:30', ianaTz: 'Asia/Kolkata' },
  // +05:45 Nepal
  { id: 'kathmandu', city: 'Kathmandu', region: 'Bagmati', country: 'Nepal', lat: 27.7172, lon: 85.324, tzOffsetMinutes: 345, tzLabel: '+05:45', ianaTz: 'Asia/Kathmandu' },
  // +06:00 Bangladesh
  { id: 'dhaka', city: 'Dhaka', region: 'Dhaka', country: 'Bangladesh', lat: 23.8103, lon: 90.4125, tzOffsetMinutes: 360, tzLabel: '+06:00', ianaTz: 'Asia/Dhaka' },
  // 00:00 UK
  { id: 'london', city: 'London', region: 'England', country: 'UK', lat: 51.5074, lon: -0.1278, tzOffsetMinutes: 0, tzLabel: '+00:00', ianaTz: 'Europe/London' },
  // +01:00 Europe
  { id: 'berlin', city: 'Berlin', region: 'Germany', country: 'Germany', lat: 52.52, lon: 13.405, tzOffsetMinutes: 60, tzLabel: '+01:00', ianaTz: 'Europe/Berlin' },
  { id: 'amsterdam', city: 'Amsterdam', region: 'Netherlands', country: 'Netherlands', lat: 52.3676, lon: 4.9041, tzOffsetMinutes: 60, tzLabel: '+01:00', ianaTz: 'Europe/Amsterdam' },
  { id: 'rome', city: 'Rome', region: 'Italy', country: 'Italy', lat: 41.9028, lon: 12.4964, tzOffsetMinutes: 60, tzLabel: '+01:00', ianaTz: 'Europe/Rome' },
  // +02:00
  { id: 'athens', city: 'Athens', region: 'Attica', country: 'Greece', lat: 37.9838, lon: 23.7275, tzOffsetMinutes: 120, tzLabel: '+02:00', ianaTz: 'Europe/Athens' },
  // +03:00
  { id: 'moscow', city: 'Moscow', region: 'Moscow', country: 'Russia', lat: 55.7558, lon: 37.6173, tzOffsetMinutes: 180, tzLabel: '+03:00', ianaTz: 'Europe/Moscow' },
  // +04:00
  { id: 'dubai', city: 'Dubai', region: 'Dubai', country: 'UAE', lat: 25.2048, lon: 55.2708, tzOffsetMinutes: 240, tzLabel: '+04:00', ianaTz: 'Asia/Dubai' },
  // +07:00
  { id: 'bangkok', city: 'Bangkok', region: 'Bangkok', country: 'Thailand', lat: 13.7563, lon: 100.5018, tzOffsetMinutes: 420, tzLabel: '+07:00', ianaTz: 'Asia/Bangkok' },
  // +08:00
  { id: 'singapore', city: 'Singapore', region: 'SG', country: 'Singapore', lat: 1.3521, lon: 103.8198, tzOffsetMinutes: 480, tzLabel: '+08:00', ianaTz: 'Asia/Singapore' },
  { id: 'perth', city: 'Perth', region: 'WA', country: 'Australia', lat: -31.9505, lon: 115.8605, tzOffsetMinutes: 480, tzLabel: '+08:00', ianaTz: 'Australia/Perth' },
  // +09:00
  { id: 'tokyo', city: 'Tokyo', region: 'Kanto', country: 'Japan', lat: 35.6762, lon: 139.6503, tzOffsetMinutes: 540, tzLabel: '+09:00', ianaTz: 'Asia/Tokyo' },
  // +10:00
  { id: 'sydney', city: 'Sydney', region: 'NSW', country: 'Australia', lat: -33.8688, lon: 151.2093, tzOffsetMinutes: 600, tzLabel: '+10:00', ianaTz: 'Australia/Sydney' },
  // +12:00
  { id: 'auckland', city: 'Auckland', region: 'North Island', country: 'New Zealand', lat: -36.8485, lon: 174.7633, tzOffsetMinutes: 720, tzLabel: '+12:00', ianaTz: 'Pacific/Auckland' },
  // -03:00
  { id: 'buenos-aires', city: 'Buenos Aires', region: 'CABA', country: 'Argentina', lat: -34.6037, lon: -58.3816, tzOffsetMinutes: -180, tzLabel: '-03:00', ianaTz: 'America/Argentina/Buenos_Aires' },
  // -05:00
  { id: 'new-york', city: 'New York', region: 'NY', country: 'USA', lat: 40.7128, lon: -74.006, tzOffsetMinutes: -300, tzLabel: '-05:00', ianaTz: 'America/New_York' },
  { id: 'toronto', city: 'Toronto', region: 'ON', country: 'Canada', lat: 43.6532, lon: -79.3832, tzOffsetMinutes: -300, tzLabel: '-05:00', ianaTz: 'America/Toronto' },
  // -06:00
  { id: 'chicago', city: 'Chicago', region: 'IL', country: 'USA', lat: 41.8781, lon: -87.6298, tzOffsetMinutes: -360, tzLabel: '-06:00', ianaTz: 'America/Chicago' },
  { id: 'houston', city: 'Houston', region: 'TX', country: 'USA', lat: 29.7604, lon: -95.3698, tzOffsetMinutes: -360, tzLabel: '-06:00', ianaTz: 'America/Chicago' },
  // -07:00
  { id: 'denver', city: 'Denver', region: 'CO', country: 'USA', lat: 39.7392, lon: -104.9903, tzOffsetMinutes: -420, tzLabel: '-07:00', ianaTz: 'America/Denver' },
  // -08:00
  { id: 'los-angeles', city: 'Los Angeles', region: 'CA', country: 'USA', lat: 34.0522, lon: -118.2437, tzOffsetMinutes: -480, tzLabel: '-08:00', ianaTz: 'America/Los_Angeles' },
];

const TITHI_NAMES = [
  'Pratipat', 'Dvitīyā', 'Tṛtīyā', 'Caturthī', 'Pañcamī',
  'Ṣaṣṭhī', 'Saptamī', 'Aṣṭamī', 'Navamī', 'Daśamī',
  'Ekādaśī', 'Dvādaśī', 'Trayodaśī', 'Caturdaśī', 'Pūrṇimā',
  'Pratipat', 'Dvitīyā', 'Tṛtīyā', 'Caturthī', 'Pañcamī',
  'Ṣaṣṭhī', 'Saptamī', 'Aṣṭamī', 'Navamī', 'Daśamī',
  'Ekādaśī', 'Dvādaśī', 'Trayodaśī', 'Caturdaśī', 'Amāvasyā',
];

const NAKSHATRA_NAMES = [
  'Aśvinī', 'Bharaṇī', 'Kṛttikā', 'Rohiṇī', 'Mṛgaśīrṣa', 'Ārdrā',
  'Punarvasu', 'Puṣya', 'Āśleṣā', 'Maghā', 'P.Phalguṇī', 'U.Phalguṇī',
  'Hasta', 'Citrā', 'Svātī', 'Viśākhā', 'Anurādhā', 'Jyeṣṭhā',
  'Mūla', 'Pūrvāṣāḍhā', 'Uttarāṣāḍhā', 'Śravaṇa', 'Dhaniṣṭhā', 'Śatabhiṣā',
  'P.Bhādrapada', 'U.Bhādrapada', 'Revatī',
];

const VAISHNAVA_MASAS = [
  'Viṣṇu (Caitra)',
  'Madhusūdana (Vaiśākha)',
  'Trivikrama (Jyeṣṭha)',
  'Vāmana (Āṣāḍha)',
  'Śrīdhara (Śrāvaṇa)',
  'Hṛṣīkeśa (Bhādra)',
  'Padmanābha (Āśvina)',
  'Dāmodara (Kārtika)',
  'Keśava (Mārgaśīrṣa)',
  'Nārāyaṇa (Pauṣa)',
  'Mādhava (Māgha)',
  'Govinda (Phālguna)',
];

const EKADASHI_NAMES: Record<string, { name: string; significance: string; katha?: string }> = {
  'Viṣṇu (Caitra)_G': { name: 'Kāmadā Ekādaśī', significance: 'Fulfils pure spiritual desires and removes sinful reactions', katha: 'Described in the Varāha Purāṇa by Lord Kṛṣṇa to Yudhiṣṭhira Mahārāja. Lalitā and Puṇḍarīka, separated by a curse from King Puṇḍarīka that turned Puṇḍarīka into a cannibalistic rākṣasa, were reunited and delivered to the spiritual world when Lalitā strictly observed Kāmadā Ekādaśī and offered its merit for her husband.' },
  'Viṣṇu (Caitra)_K': { name: 'Pāpamocanī Ekādaśī', significance: 'Destroys all karmic bondage', katha: 'In the Bhaviṣyottara Purāṇa, Medhāvī Ṛṣi and the celestial Mañjughoṣā were freed from severe curses and regained their spiritual effulgence by observing Pāpamocanī Ekādaśī with full devotion to Lord Viṣṇu.' },
  'Madhusūdana (Vaiśākha)_G': { name: 'Mohinī Ekādaśī', significance: 'Frees one from material illusion', katha: 'Narrated in the Kūrma Purāṇa: Dhṛṣṭabuddhi, a degraded prince who squandered his wealth in sinful life, was instructed by Sage Kauṇḍinya to fast on Mohinī Ekādaśī. By its potency, all his sinful reactions were burned to ashes and he attained liberation.' },
  'Madhusūdana (Vaiśākha)_K': { name: 'Varūthinī Ekādaśī', significance: 'Bestows spiritual fortune and protection', katha: 'Lord Kṛṣṇa told Yudhiṣṭhira that observing Varūthinī Ekādaśī surpasses the merit of donating gold or elephants, protects the devotee from all misfortune, and awards pure bhakti.' },
  'Trivikrama (Jyeṣṭha)_G': { name: 'Pāṇḍava Nirjalā Ekādaśī', significance: 'Observing without water grants the merit of all 24 Ekādaśīs', katha: 'Bhīmasena asked Śrīla Vyāsadeva how he could attain the merit of all Ekādaśīs despite his intense hunger (Vṛkodara fire). Vyāsadeva instructed him to observe Jyeṣṭha Śukla Ekādaśī without even a drop of water—hence it is famous as Bhīma / Pāṇḍava Nirjalā Ekādaśī.' },
  'Trivikrama (Jyeṣṭha)_K': { name: 'Aparā Ekādaśī', significance: 'Bestows unlimited spiritual merit', katha: 'Glorified in the Brahmāṇḍa Purāṇa as a sacred raft that carries the soul across the ocean of material existence and washes away even the gravest offenses.' },
  'Vāmana (Āṣāḍha)_G': { name: 'Śayanā Ekādaśī', significance: 'Lord Viṣṇu enters His four-month yogic slumber; Chāturmāsya begins', katha: 'Marks the start of Cāturmāsya, when Lord Viṣṇu rests on Ananta Śeṣa in the Ocean of Milk. Devotees take special vows for the four rainy months to deepen their hearing, chanting, and simplicity.' },
  'Vāmana (Āṣāḍha)_K': { name: 'Yoginī Ekādaśī', significance: 'Removes severe material distress', katha: 'Hemamālī, a gardener of Kuvera cursed with leprosy for neglecting his flower service to Lord Śiva, was cured and restored to bliss by observing Yoginī Ekādaśī under the guidance of Mārkaṇḍeya Ṛṣi.' },
  'Śrīdhara (Śrāvaṇa)_G': { name: 'Putradā Ekādaśī', significance: 'Blesses devotees with devotion and auspiciousness', katha: 'King Mahījit of Māhiṣmatī had no heir despite pious rule. Following Sage Lomaśa’s instruction, he and his queen observed Śrāvaṇa Śukla Ekādaśī, and were blessed with a virtuous son.' },
  'Śrīdhara (Śrāvaṇa)_K': { name: 'Kāmikā Ekādaśī', significance: 'Glorifies worship of Lord Śrīdhara with Tulasī', katha: 'In the Brahma-vaivarta Purāṇa, Lord Kṛṣṇa declares that offering a single Tulasī leaf to Lord Śrīdhara on Kāmikā Ekādaśī frees one from all sins and grants residence in Vaikuṇṭha.' },
  'Hṛṣīkeśa (Bhādra)_G': { name: 'Pārśvā Ekādaśī', significance: 'Lord Viṣṇu turns onto His side during yogic slumber', katha: 'Also known as Vāmana Ekādaśī; Lord Viṣṇu turns from His left side to His right during Cāturmāsya. Worshipping Lord Vāmanadeva on this day fulfills all spiritual aspirations.' },
  'Hṛṣīkeśa (Bhādra)_K': { name: 'Annadā (Ajā) Ekādaśī', significance: 'Delivers one from all past reactions', katha: 'King Hariścandra, reduced to working at a cremation ground after losing his kingdom, was guided by Sage Gautama to observe Ajā Ekādaśī—whereupon his kingdom, son, and spiritual glory were all restored.' },
  'Padmanābha (Āśvina)_G': { name: 'Pāśāṅkuśā Ekādaśī', significance: 'Grants liberation and devotional strength', katha: 'Glorified in the Brahma-vaivarta Purāṇa: observing this Ekādaśī delivers ten generations of ancestors and destroys the fear of Yamarāja.' },
  'Padmanābha (Āśvina)_K': { name: 'Indirā Ekādaśī', significance: 'Delivers ancestors to the spiritual abode', katha: 'King Indrasena observed Indirā Ekādaśī at Nārada Muni’s request and offered the merit to his late father, who was immediately elevated from Yamaloka to Vaikuṇṭha.' },
  'Dāmodara (Kārtika)_G': { name: 'Utthānā (Devotthāna) Ekādaśī', significance: 'Lord Viṣṇu awakens; Bhīṣma Pañcaka begins', katha: 'Lord Viṣṇu awakens from His four-month yogic sleep, concluding Cāturmāsya and inaugurating the sacred five days of Bhīṣma Pañcaka in the holy month of Dāmodara.' },
  'Dāmodara (Kārtika)_K': { name: 'Ramā Ekādaśī', significance: 'Observed in the holy month of Kārtika (Dāmodara)', katha: 'King Mucukunda’s daughter Candrabhāgā observed Ramā Ekādaśī strictly, and through her devotion her husband Śobhana—who died from weakness—attained a radiant celestial kingdom and later eternal devotion.' },
  'Keśava (Mārgaśīrṣa)_G': { name: 'Mokṣadā Ekādaśī & Gītā Jayantī', significance: 'The sacred day Lord Kṛṣṇa spoke Bhagavad-gītā to Arjuna', katha: 'King Vaikhānasa saw his father suffering in hell in a dream and sought Parvata Muni’s help. By observing Mokṣadā Ekādaśī and offering its merit, his father was immediately liberated. This same sacred tithi is Gītā Jayantī—when Lord Kṛṣṇa spoke Bhagavad-gītā to Arjuna at Kurukṣetra.' },
  'Keśava (Mārgaśīrṣa)_K': { name: 'Utpannā Ekādaśī', significance: 'Appearance day of Ekādaśī Devī from Lord Viṣṇu', katha: 'When the demon Mura threatened the demigods, Lord Viṣṇu rested in a cave at Badarikāśrama. As Mura raised his weapon, a radiant goddess—Ekādaśī Devī—manifested from the Lord’s body and slew Mura. Pleased, Lord Viṣṇu declared her the supreme day of fasting for attaining pure bhakti.' },
  'Nārāyaṇa (Pauṣa)_G': { name: 'Putradā Ekādaśī', significance: 'Sacred Gaura Ekādaśī of Pauṣa', katha: 'King Suketumān of Bhadrāvatī and his queen Śaibyā were childless and distressed. Guided by sages on the banks of Mānasarovara, they observed Pauṣa Śukla Ekādaśī and were blessed with a noble son.' },
  'Nārāyaṇa (Pauṣa)_K': { name: 'Saphalā Ekādaśī', significance: 'Grants success in devotional service', katha: 'Lumpaka, an exiled prince living in a forest beneath a banyan tree, unknowingly fasted and stayed awake all night in cold Pauṣa, offering fruits to Lord Nārāyaṇa. By that unconscious observance of Saphalā Ekādaśī, he was purified and regained his kingdom.' },
  'Mādhava (Māgha)_G': { name: 'Bhaimī (Jayā) Ekādaśī', significance: 'Appearance of Varāhadeva follows on Dvādaśī', katha: 'Mālyavān and Puṣpavatī, cursed by Indra to become piśācas in the Himālayas, were unable to eat or sleep on Māgha Śukla Ekādaśī; by fasting and chanting Nārāyaṇa’s name, they were freed from ghostly bodies and returned to heaven.' },
  'Mādhava (Māgha)_K': { name: 'Ṣaṭ-tilā Ekādaśī', significance: 'Glorifies offering sesame seeds and devotion to Lord Kṛṣṇa', katha: 'Lord Kṛṣṇa revealed to Pulastya Muni how a charitable brāhmaṇī who lacked food charity learned to offer sesame (tilā) in six ways on this Ekādaśī, attaining eternal abundance in Vaikuṇṭha.' },
  'Govinda (Phālguna)_G': { name: 'Āmalakī Ekādaśī', significance: 'Worship of Lord Govinda beneath the Āmalakī tree', katha: 'King Citraratha and his citizens worshipped Lord Viṣṇu beneath an Āmalakī tree on Phālguna Śukla Ekādaśī; even a passing hunter who stayed awake watching the festival was purified and attained a royal birth.' },
  'Govinda (Phālguna)_K': { name: 'Vijayā Ekādaśī', significance: 'Grants victory over material obstacles', katha: 'Before crossing the ocean to Laṅkā, Lord Rāmacandra was advised by Sage Bakadālbhya to observe Vijayā Ekādaśī with His army, ensuring complete victory over Rāvaṇa.' },
};

export interface VaisnavaFestivalItem {
  name: string;
  category: 'festival' | 'appearance' | 'disappearance';
  fasting?: string;
  significance: string;
  katha?: string;
}

// Notable Gaudiya Vaisnava festivals, appearances & disappearances keyed by "Masa_Paksha_TithiNum" (1-15)
const LUNAR_FESTIVALS: Record<string, VaisnavaFestivalItem[]> = {
  // Viṣṇu (Caitra)
  'Viṣṇu (Caitra)_K_8': [{
    name: 'Śrīla Śrīvāsa Paṇḍita Appearance',
    category: 'appearance',
    significance: 'Principal member of the Pañca-tattva and intimate associate of Śrī Caitanya Mahāprabhu.',
    katha: 'Śrīla Śrīvāsa Paṇḍita (an incarnation of Nārada Muni) hosted the nightly ecstatic saṅkīrtana pastimes of Śrī Caitanya Mahāprabhu at his courtyard (Śrīvāsa-āṅgana) in Māyāpura. Even when his young son passed away during kīrtana, Śrīvāsa forbade his family from crying lest it disturb Mahāprabhu’s dancing; Mahāprabhu later revived the boy briefly to speak transcendental truth and console the family.',
  }],
  'Viṣṇu (Caitra)_G_9': [{
    name: 'Śrī Rāma Navamī',
    category: 'appearance',
    fasting: 'Fast till sunset',
    significance: 'Appearance of Supreme Lord Śrī Rāmacandra in Ayodhyā.',
    katha: 'At midday on Caitra Śukla Navamī, Lord Śrī Rāmacandra appeared as the son of Mahārāja Daśaratha and Queen Kauśalyā in Ayodhyā to uphold dharma, protect the sages, and annihilate Rāvaṇa. His life with Sītā Devī, Lakṣmaṇa, and Hanumān exemplifies ideal devotion, truth, and surrender.',
  }],
  'Viṣṇu (Caitra)_G_15': [{
    name: 'Śrī Balarāma Rāsa-yātrā & Śrī Vāṁśīvadana Ṭhākura Appearance',
    category: 'festival',
    significance: 'Spring Rāsa pastime of Lord Balarāma & Appearance of Śrī Vāṁśīvadana Ṭhākura.',
    katha: 'During the spring full moon of Caitra, Lord Balarāma performed His own Rāsa-līlā in Vṛndāvana on the banks of the Yamunā, attracting the river closer with His plow. On this same day appeared Śrī Vāṁśīvadana Ṭhākura (the flute of Kṛṣṇa), who cared for Śrīmatī Viṣṇupriyā Devī and Mahāprabhu’s deity in Navadvīpa.',
  }],

  // Madhusūdana (Vaiśākha)
  'Madhusūdana (Vaiśākha)_K_10': [{
    name: 'Śrīla Vṛndāvana dāsa Ṭhākura Appearance',
    category: 'appearance',
    significance: 'Author of Śrī Caitanya-bhāgavata and Vyāsadeva of Caitanya-līlā.',
    katha: 'Son of Nārāyaṇī Devī (niece of Śrīvāsa Paṇḍita) and disciple of Lord Nityānanda Prabhu, Śrīla Vṛndāvana dāsa Ṭhākura authored Śrī Caitanya-bhāgavata, the foundational Bengali biography detailing the childhood, Navadvīpa, and saṅkīrtana pastimes of Gaura-Nityānanda.',
  }],
  'Madhusūdana (Vaiśākha)_G_3': [{
    name: 'Akṣaya Tṛtīyā & Candana Yātrā Begins',
    category: 'festival',
    significance: '21-day Sandalwood Festival of Lord Jagannātha & beginning of Ratha construction.',
    katha: 'To soothe the Lord during the intense summer heat, devotees smear the Deities with cooling sandalwood paste (candana) mixed with camphor and rosewater for 21 days. On this auspicious day in Purī, Śrīla Mādhavendra Purī’s transcendental desire to cool Gopāla with Malaya sandalwood is remembered.',
  }],
  'Madhusūdana (Vaiśākha)_G_9': [{
    name: 'Śrīmatī Sītā Devī & Śrī Jāhnavā Mātā Appearance',
    category: 'appearance',
    significance: 'Appearance of Śrīmatī Sītā Devī (consort of Advaita Ācārya) & Śrī Jāhnavā Ṭhākurāṇī.',
    katha: 'Śrīmatī Sītā Devī, wife of Śrī Advaita Ācārya, motherly tended to baby Nimāi in Navadvīpa. On this same day appeared Śrī Jāhnavā Mātā (eternal consort of Lord Nityānanda Prabhu), who presided over the historic Kheturi Mahotsava and guided the Gauḍīya Vaiṣṇava community after Mahāprabhu’s disappearance.',
  }],
  'Madhusūdana (Vaiśākha)_G_14': [{
    name: 'Śrī Nṛsiṁha Caturdaśī',
    category: 'appearance',
    fasting: 'Fast till dusk',
    significance: 'Appearance of Lord Nṛsiṁhadeva to protect Prahlāda Mahārāja.',
    katha: 'At twilight on Vaiśākha Śukla Caturdaśī, when Hiraṇyakaśipu struck a palace pillar mocking Prahlāda’s faith, Supreme Lord Śrī Nṛsiṁhadeva burst forth in His half-man, half-lion form. Slaying the demon on His lap at the doorway without violating Brahmā’s boons, the Lord lovingly placed His lotus hand on Prahlāda’s head.',
  }],
  'Madhusūdana (Vaiśākha)_G_15': [{
    name: 'Śrī Parameśvarī dāsa Ṭhākura Disappearance',
    category: 'disappearance',
    significance: 'Intimate cowherd-boy associate of Lord Nityānanda Prabhu.',
    katha: 'One of the dvādaśa-gopālas (twelve cowherd friends), Śrī Parameśvarī dāsa Ṭhākura accompanied Lord Nityānanda Prabhu throughout Bengal, spreading congregational chanting and unconditional mercy to every household.',
  }],

  // Trivikrama (Jyeṣṭha)
  'Trivikrama (Jyeṣṭha)_G_10': [{
    name: 'Gaṅgā Pūjā & Śrī Baladeva Vidyābhūṣaṇa Disappearance',
    category: 'disappearance',
    significance: 'Advent of Mother Gaṅgā & Disappearance of the author of Govinda-bhāṣya.',
    katha: 'Celebrates King Bhagīratha bringing Mother Gaṅgā from the heavens to purify the earth. Also honors Śrīla Baladeva Vidyābhūṣaṇa, who miraculously composed the Govinda-bhāṣya commentary on Vedānta-sūtra in Jaipur in a few days by the grace of Lord Govindadeva, defending Gauḍīya Vaiṣṇavism’s legitimacy.',
  }],
  'Trivikrama (Jyeṣṭha)_G_13': [{
    name: 'Pāṇihāṭi Ciḍā-dadhi Mahotsava',
    category: 'festival',
    significance: 'Chipped-rice and yogurt festival of Śrīla Raghunātha dāsa Gosvāmī.',
    katha: 'When young Raghunātha dāsa approached Lord Nityānanda Prabhu at Pāṇihāṭi on the banks of the Gaṅgā, Nityānanda playfully ordered him to feed all the assembled devotees with chipped rice, yogurt, condensed milk, and fruits. Kṛṣṇa and Mahāprabhu invisibly joined the feast, and Nityānanda blessed Raghunātha to attain Mahāprabhu’s shelter in Purī.',
  }],
  'Trivikrama (Jyeṣṭha)_G_15': [{
    name: 'Snāna Yātrā of Lord Jagannātha',
    category: 'festival',
    significance: 'Grand bathing ceremony of Lord Jagannātha, Baladeva & Subhadrā.',
    katha: 'In Jagannātha Purī, the Deities are brought out to the Snāna-vedī and bathed with 108 pots of sacred aromatic water. Afterward, out of love for His devotees, Lord Jagannātha appears as Gaṇeśa-veśa (for Gaṇapati Bhaṭṭa) and then enters two weeks of seclusion (Anavasara) before Ratha Yātrā.',
  }],

  // Vāmana (Āṣāḍha)
  'Vāmana (Āṣāḍha)_K_1': [{
    name: 'Śrīla Śyāmānanda Paṇḍita Disappearance',
    category: 'disappearance',
    significance: 'Great Gauḍīya Ācārya who preached across Odisha and Bengal.',
    katha: 'Disciple of Hṛdaya Caitanya and student of Śrīla Jīva Gosvāmī in Vṛndāvana, Śrīla Śyāmānanda Paṇḍita once found Śrīmatī Rādhārāṇī’s golden ankle-bell while sweeping Sevā-kuñja. Rādhārāṇī personally placed its impression on his forehead as the distinct Śyāmānandī tilaka.',
  }],
  'Vāmana (Āṣāḍha)_K_5': [{
    name: 'Śrīla Vakreśvara Paṇḍita Disappearance',
    category: 'disappearance',
    significance: 'Intimate associate of Śrī Caitanya Mahāprabhu famous for ecstatic dancing.',
    katha: 'Śrīla Vakreśvara Paṇḍita could dance continuously for 72 hours in Mahāprabhu’s kīrtana without tiring. Mahāprabhu once embraced him and prayed for one wing like Garuḍa so He could carry Vakreśvara everywhere.',
  }],
  'Vāmana (Āṣāḍha)_G_2': [{
    name: 'Ratha Yātrā of Lord Jagannātha',
    category: 'festival',
    significance: 'Grand Chariot Festival of Jagannātha, Baladeva & Subhadrā.',
    katha: 'Lord Jagannātha, Baladeva, and Subhadrā Devī ascend three towering wooden chariots from the Purī Temple to the Guṇḍicā Temple—symbolizing the gopīs of Vṛndāvana pulling Kṛṣṇa back from Kurukṣetra to Vṛndāvana. Śrī Caitanya Mahāprabhu personally swept the road before the chariots and danced in seven kīrtana parties.',
  }],
  'Vāmana (Āṣāḍha)_G_10': [{
    name: 'Ulṭā Ratha (Return Chariot Festival)',
    category: 'festival',
    significance: 'Return journey of Lord Jagannātha from Guṇḍicā back to Śrī Mandira.',
    katha: 'After nine days of blissful pastimes at the Guṇḍicā Temple, Lord Jagannātha, Baladeva, and Subhadrā return to the main temple in Purī, greeted by Lakṣmī Devī at the gate.',
  }],
  'Vāmana (Āṣāḍha)_G_15': [{
    name: 'Guru Pūrṇimā & Śrīla Sanātana Gosvāmī Disappearance',
    category: 'disappearance',
    significance: 'Honoring the Spiritual Master & Disappearance of Śrīla Sanātana Gosvāmī.',
    katha: 'Guru Pūrṇimā (Vyāsa Pūrṇimā) honors Śrīla Vyāsadeva and the unbroken guru-paramparā. On this day in Vṛndāvana, Śrīla Sanātana Gosvāmī—eldest of the Six Gosvāmīs, author of Hari-bhakti-vilāsa and Bṛhad-bhāgavatāmṛta, and worshipper of Śrī Madana-mohana—entered eternal līlā.',
  }],

  // Śrīdhara (Śrāvaṇa)
  'Śrīdhara (Śrāvaṇa)_K_5': [{
    name: 'Śrīla Gopāla Bhaṭṭa Gosvāmī Disappearance',
    category: 'disappearance',
    significance: 'One of the Six Gosvāmīs of Vṛndāvana and worshipper of Śrī Rādhā-Ramaṇa.',
    katha: 'Hailing from Śrīraṅgam in South India, Gopāla Bhaṭṭa served Mahāprabhu as a boy and later established the worship of Śrī Rādhā-Ramaṇajī in Vṛndāvana when his Śālagrāma-śilā miraculously manifested into a breathtaking self-manifested Deity of Kṛṣṇa.',
  }],
  'Śrīdhara (Śrāvaṇa)_K_8': [{
    name: 'Śrīla Lokanātha Gosvāmī Disappearance',
    category: 'disappearance',
    significance: 'Renowned Vṛndāvana saint and spiritual master of Narottama dāsa Ṭhākura.',
    katha: 'Ordered by Mahāprabhu to go to Vṛndāvana before anyone else, Lokanātha Gosvāmī discovered many lost holy places and established the Deity of Śrī Rādhā-Vinoda. He accepted only one disciple—Śrīla Narottama dāsa Ṭhākura—melted by Narottama’s humble night-time service.',
  }],
  'Śrīdhara (Śrāvaṇa)_G_11': [{
    name: 'Jhulana Yātrā Begins',
    category: 'festival',
    significance: '5-day Monsoon Swing Festival of Śrī Śrī Rādhā-Kṛṣṇa.',
    katha: 'From Śrāvaṇa Śukla Ekādaśī to Balarāma Pūrṇimā, temples decorate an ornate floral swing where Śrī Śrī Rādhā-Kṛṣṇa are gently swung by devotees singing monsoon melodies and offering fresh flowers.',
  }],
  'Śrīdhara (Śrāvaṇa)_G_15': [{
    name: 'Śrī Balarāma Pūrṇimā (Appearance)',
    category: 'appearance',
    fasting: 'Fast till noon',
    significance: 'Appearance of Lord Balarāma, the Original Spiritual Master (Ādi-Guru).',
    katha: 'Lord Balarāma appeared as the elder brother of Śrī Kṛṣṇa in Gokula. As the embodiment of sandhinī-śakti and the original guru, He gives devotees spiritual strength ("nāyam ātmā bala-hīnena labhyaḥ") to serve Kṛṣṇa.',
  }],

  // Hṛṣīkeśa (Bhādra)
  'Hṛṣīkeśa (Bhādra)_K_8': [{
    name: 'Śrī Kṛṣṇa Janmāṣṭamī',
    category: 'appearance',
    fasting: 'Fast till midnight',
    significance: 'Sacred Appearance of Supreme Personality of Godhead Śrī Kṛṣṇa.',
    katha: 'At midnight in Mathurā’s prison cell, during torrential rains on Bhādra Kṛṣṇa Aṣṭamī, Lord Śrī Kṛṣṇa appeared before Vasudeva and Devakī in His four-armed Viṣṇu form before transforming into an enchanting newborn baby. Vasudeva carried Him across the flooding Yamunā to Gokula, where Mother Yaśodā and Nanda Mahārāja celebrated with boundless joy.',
  }],
  'Hṛṣīkeśa (Bhādra)_K_9': [{
    name: 'Śrīla Prabhupāda Appearance (Nandotsava)',
    category: 'appearance',
    fasting: 'Fast till noon',
    significance: 'Vyāsa-pūjā of His Divine Grace A.C. Bhaktivedanta Swami Prabhupada.',
    katha: 'On the very day after Janmāṣṭamī (Nandotsava) in 1896, Abhay Charan De appeared in Calcutta. At age 69, carrying only forty rupees and trunks of Śrīmad-Bhāgavatam, he sailed to America, founded ISKCON, translated over 70 volumes of Vedic scripture, and flooded the entire world with the Hare Kṛṣṇa Mahā-mantra.',
  }],
  'Hṛṣīkeśa (Bhādra)_G_8': [{
    name: 'Śrī Rādhāṣṭamī',
    category: 'appearance',
    fasting: 'Fast till noon',
    significance: 'Appearance of Śrīmatī Rādhārāṇī, Queen of Vṛndāvana.',
    katha: 'King Vṛṣabhānu found a radiant golden lotus in the Yamunā at Rāvala, and within its petals lay baby Śrīmatī Rādhārāṇī. She kept Her eyes closed until baby Kṛṣṇa crawled before Her, revealing Her supreme, eternal love as the hlādinī-śakti (pleasure potency) of the Lord.',
  }],
  'Hṛṣīkeśa (Bhādra)_G_12': [{
    name: 'Śrī Vāmana Dvādaśī & Śrīla Jīva Gosvāmī Appearance',
    category: 'appearance',
    significance: 'Appearance of Lord Vāmanadeva & Śrīla Jīva Gosvāmī.',
    katha: 'Lord Vāmanadeva appeared as the dwarf brāhmaṇa who begged three paces of land from Bali Mahārāja and covered the universe in two steps, accepting Bali’s own surrender as the third. On this day also appeared Śrīla Jīva Gosvāmī, the prolific philosopher-saint of Vṛndāvana who authored the Ṣaṭ-sandarbhas.',
  }],
  'Hṛṣīkeśa (Bhādra)_G_13': [{
    name: 'Śrīla Bhaktivinoda Ṭhākura Appearance',
    category: 'appearance',
    fasting: 'Fast till noon',
    significance: 'Seventh Gosvāmī & pioneer of the global Kṛṣṇa consciousness renaissance.',
    katha: 'Serving as a high-ranking magistrate while authoring over 100 devotional books (including Jaiva-dharma and Śaraṇāgati), Śrīla Bhaktivinoda Ṭhākura rediscovered Lord Caitanya’s birthplace at Yoga-pīṭha in Māyāpura and prophesied that people of all nations would chant Hare Kṛṣṇa together.',
  }],

  // Padmanābha (Āśvina)
  'Padmanābha (Āśvina)_G_10': [{
    name: 'Vijayā Daśamī & Śrī Madhvācārya Appearance',
    category: 'appearance',
    significance: 'Victory of Lord Rāmacandra & Appearance of Śrī Madhvācārya.',
    katha: 'Marks Lord Rāmacandra’s triumph over Rāvaṇa. Also celebrates the appearance of Śrī Madhvācārya (Ānanda Tīrtha), founder of the Brahma-Madhva-Gauḍīya sampradāya, who established pure dvaita-vāda and the worship of Lord Kṛṣṇa at Uḍupi.',
  }],

  // Dāmodara (Kārtika)
  'Dāmodara (Kārtika)_K_4': [{
    name: 'Śrīla Prabhupāda Disappearance',
    category: 'disappearance',
    fasting: 'Fast till noon',
    significance: 'Disappearance of ISKCON Founder-Ācārya His Divine Grace A.C. Bhaktivedanta Swami Prabhupada.',
    katha: 'On 14 November 1977 in Vṛndāvana, surrounded by his loving disciples chanting Hare Kṛṣṇa and reciting Śrīmad-Bhāgavatam, Śrīla Prabhupāda departed this world—leaving behind 108 temples, farm communities, and the timeless legacy of his books and instructions.',
  }],
  'Dāmodara (Kārtika)_K_15': [{
    name: 'Dīpāvalī & Śrī Dāmodara Pūjā',
    category: 'festival',
    significance: 'Festival of Lights & Lord Kṛṣṇa’s Dāmodara-līlā.',
    katha: 'Honors Lord Rāmacandra’s triumphant return to Ayodhyā illuminated by millions of lamps, and Baby Kṛṣṇa’s sweet pastime in Gokula where Mother Yaśodā bound Him to a grinding mortar with ropes of pure maternal love—after every rope fell short by two fingers until Kṛṣṇa saw her exhaustion.',
  }],
  'Dāmodara (Kārtika)_G_1': [{
    name: 'Govardhana Pūjā & Annakūṭa',
    category: 'festival',
    significance: 'Worship of Girirāja Govardhana & Mountain of Prasādam.',
    katha: 'When Indra sent devastating rains upon Vraja after Kṛṣṇa stopped the Indra-yajña, seven-year-old Kṛṣṇa effortlessly lifted Govardhana Hill on the little finger of His left hand for seven days, sheltering all the Vrajavāsīs and cows underneath.',
  }],
  'Dāmodara (Kārtika)_G_8': [{
    name: 'Gopāṣṭamī',
    category: 'festival',
    significance: 'The day Lord Kṛṣṇa graduated from herding calves to herding full-grown cows.',
    katha: 'On Kārtika Śukla Aṣṭamī, Nanda Mahārāja performed a joyful ceremony entrusting Kṛṣṇa and Balarāma with the care of the cows in Vṛndāvana’s forests—marking Kṛṣṇa’s transition from kaumāra to paugaṇḍa age.',
  }],
  'Dāmodara (Kārtika)_G_15': [{
    name: 'Śrī Kṛṣṇa Rāsa-yātrā & Kārtika Vrata Ends',
    category: 'festival',
    significance: 'Conclusion of the holy month of Dāmodara (Kārtika) & Tulasī Vivāha.',
    katha: 'Marks the divine Śarad Rāsa-līlā of Śrī Śrī Rādhā-Kṛṣṇa on the banks of the Yamunā and the conclusion of the sacred month-long Kārtika Vrata, during which devotees offer ghee lamps to Lord Dāmodara.',
  }],

  // Keśava (Mārgaśīrṣa) — e.g. Dec 2026
  'Keśava (Mārgaśīrṣa)_K_11': [{
    name: 'Śrīla Narahari Sarakāra Ṭhākura Disappearance',
    category: 'disappearance',
    significance: 'Intimate associate of Śrī Caitanya Mahāprabhu in Śrīkhaṇḍa.',
    katha: 'Śrīla Narahari Sarakāra Ṭhākura was a dear, eternal associate of Śrī Caitanya Mahāprabhu from Śrīkhaṇḍa (identified in Gaura-gaṇoddeśa-dīpikā as Madhumatī-sakhī in Kṛṣṇa-līlā). He composed the famous Śrī Kṛṣṇa-bhajanāmṛta and countless Bengali kīrtanas glorifying Gaura-Nityānanda, and was the śikṣā-guru of Śrīla Locana dāsa Ṭhākura (author of Caitanya-maṅgala).',
  }],
  'Keśava (Mārgaśīrṣa)_K_12': [{
    name: 'Śrī Kāliya Kṛṣṇadāsa Disappearance',
    category: 'disappearance',
    significance: 'Faithful personal servant of Śrī Caitanya Mahāprabhu during His South India tour.',
    katha: 'Born near Kālnā in Bengal, Śrī Kāliya Kṛṣṇadāsa served as Lord Caitanya Mahāprabhu’s personal attendant during His arduous two-year pilgrimage across South India. Carrying the Lord’s waterpot and cloth, he once wandered off toward the Bhaṭṭathāri camp in Kerala and was compassionately rescued by Mahāprabhu Himself. Later, Lord Nityānanda sent him back to Bengal to preach Hari-nāma.',
  }],
  'Keśava (Mārgaśīrṣa)_K_13': [{
    name: 'Śrī Sāraṅga Ṭhākura Disappearance',
    category: 'disappearance',
    significance: 'Intimate associate of Mahāprabhu at Modadruma-dvīpa (Māmagāchī).',
    katha: 'Śrī Sāraṅga Ṭhākura (known as Sāraṅga Murāri) lived beneath a bakula tree in Modadruma-dvīpa, Navadvīpa. Always absorbed in chanting Hare Kṛṣṇa, he felt reluctant to accept disciples until Mahāprabhu ordered him to initiate the very first person he saw the next morning. At dawn, seeing a lifeless boy floating down the Gaṅgā on a banana trunk, he touched the boy’s feet and whispered Hare Kṛṣṇa—immediately reviving him! That boy became the renowned Murāri Caitanya dāsa.',
  }],
  'Keśava (Mārgaśīrṣa)_G_11': [{
    name: 'Gītā Jayantī (Advent of Bhagavad-gītā)',
    category: 'festival',
    significance: 'The sacred anniversary when Lord Śrī Kṛṣṇa spoke the 700 verses of Bhagavad-gītā to Arjuna.',
    katha: 'Over 5,000 years ago on the battlefield of Kurukṣetra, seeing Arjuna overcome by bewilderment and compassion, Lord Śrī Kṛṣṇa spoke the timeless essence of all Upaniṣads—the Bhagavad-gītā. In 18 chapters, the Lord revealed karma-yoga, jñāna-yoga, and the topmost perfection of bhakti-yoga: "sarva-dharmān parityajya mām ekaṁ śaraṇaṁ vraja."',
  }],
  'Keśava (Mārgaśīrṣa)_G_15': [{
    name: 'Kātyāyanī Vrata Ends',
    category: 'festival',
    significance: 'Conclusion of the gopīs’ month-long Kātyāyanī Vrata in Vṛndāvana.',
    katha: 'Throughout the month of Mārgaśīrṣa, the unmarried gopīs of Vṛndāvana bathed early in the Yamunā, fashioned a deity of Goddess Kātyāyanī from river sand, and worshipped her praying for Śrī Kṛṣṇa, the son of Nanda Mahārāja, to become their beloved.',
  }],

  // Nārāyaṇa (Pauṣa)
  'Nārāyaṇa (Pauṣa)_K_4': [{
    name: 'Śrīla Bhaktisiddhānta Sarasvatī Ṭhākura Disappearance',
    category: 'disappearance',
    fasting: 'Fast till noon',
    significance: 'Spiritual master of Śrīla Prabhupāda & Founder of the Gauḍīya Maṭha.',
    katha: 'Known as Siṁha-guru (the lion-like spiritual master), Śrīla Bhaktisiddhānta Sarasvatī Ṭhākura established 64 Gauḍīya Maṭha temples across India, introduced the printing press ("Bṛhat-mṛdaṅga") for Vaiṣṇava literature, and gave Śrīla Prabhupāda the historic instruction to preach Kṛṣṇa consciousness in English throughout the Western world.',
  }],
  'Nārāyaṇa (Pauṣa)_K_11': [{
    name: 'Śrī Devananda Paṇḍita Disappearance',
    category: 'disappearance',
    significance: 'Great scholar of Śrīmad-Bhāgavatam in Navadvīpa.',
    katha: 'Initially proud of his scholarship, Devananda Paṇḍita once offended Śrīvāsa Paṇḍita. Later, after serving Śrīla Vakreśvara Paṇḍita humbly, Mahāprabhu forgave him and blessed him with pure understanding that Śrīmad-Bhāgavatam’s essence is pure bhakti.',
  }],
  'Nārāyaṇa (Pauṣa)_K_13': [{
    name: 'Śrī Maheśa Paṇḍita & Śrī Uddhāraṇa Datta Ṭhākura Disappearance',
    category: 'disappearance',
    significance: 'Intimate cowherd-boy associates of Lord Nityānanda Prabhu.',
    katha: 'Both Maheśa Paṇḍita and Uddhāraṇa Datta Ṭhākura were among the twelve cowherd friends (dvādaśa-gopālas) of Lord Nityānanda. Uddhāraṇa Datta served Lord Nityānanda at Saptagrāma, converting the entire merchant community there to pure devotional service.',
  }],
  'Nārāyaṇa (Pauṣa)_G_1': [{
    name: 'Śrīla Locana dāsa Ṭhākura Appearance',
    category: 'appearance',
    significance: 'Author of Śrī Caitanya-maṅgala and renowned Bengali kīrtana poet.',
    katha: 'Disciple of Śrīla Narahari Sarakāra Ṭhākura, Śrīla Locana dāsa Ṭhākura composed Śrī Caitanya-maṅgala and heartfelt bhajans like "Parama Karuṇa, Pahū Dui Jana", capturing the boundless compassion of Gaura-Nityānanda.',
  }],
  'Nārāyaṇa (Pauṣa)_G_3': [{
    name: 'Śrīla Jīva Gosvāmī & Śrī Jagadīśa Paṇḍita Disappearance',
    category: 'disappearance',
    significance: 'Disappearance of the supreme philosopher of the Gauḍīya sampradāya.',
    katha: 'Nephew of Rūpa and Sanātana Gosvāmīs, Śrīla Jīva Gosvāmī authored over 400,000 Sanskrit verses—including the Ṣaṭ-sandarbhas and Gopāla-campū—establishing acintya-bhedābheda-tattva and protecting the Vṛndāvana temples.',
  }],

  // Mādhava (Māgha)
  'Mādhava (Māgha)_K_5': [{
    name: 'Śrīla Gopāla Bhaṭṭa Gosvāmī Appearance',
    category: 'appearance',
    significance: 'Appearance of one of the Six Gosvāmīs of Vṛndāvana.',
    katha: 'Born in Śrīraṅgam, Gopāla Bhaṭṭa Gosvāmī received Mahāprabhu’s personal mercy as a child when Mahāprabhu stayed at his father Veṅkaṭa Bhaṭṭa’s house for Cāturmāsya. Later he compiled the Sat-kriyā-sāra-dīpikā and helped compile Hari-bhakti-vilāsa.',
  }],
  'Mādhava (Māgha)_G_5': [{
    name: 'Vasanta Pañcamī & Śrīmatī Viṣṇupriyā Devī Appearance',
    category: 'appearance',
    significance: 'Beginning of spring & Appearance of Śrīmatī Viṣṇupriyā Devī.',
    katha: 'Celebrates the arrival of spring in Vṛndāvana and the appearance of Śrīmatī Viṣṇupriyā Devī (consort of Śrī Caitanya Mahāprabhu), who exemplified extreme devotion in separation—setting aside one grain of rice for every round of Hare Kṛṣṇa chanted.',
  }],
  'Mādhava (Māgha)_G_7': [{
    name: 'Śrī Advaita Ācārya Appearance',
    category: 'appearance',
    fasting: 'Fast till noon',
    significance: 'Appearance of Śrī Advaita Prabhu, who called Śrī Caitanya Mahāprabhu to descend.',
    katha: 'Seeing the world submerged in Kali-yuga materialism, Śrī Advaita Ācārya worshipped Śālagrāma-śilā with Tulasī leaves and Gaṅgā water and roared loudly in love—compelling Supreme Lord Śrī Kṛṣṇa to incarnate as Śrī Caitanya Mahāprabhu.',
  }],
  'Mādhava (Māgha)_G_12': [{
    name: 'Śrī Varāha Dvādaśī (Appearance of Lord Varāhadeva)',
    category: 'appearance',
    fasting: 'Fast till noon',
    significance: 'Appearance of Lord Varāhadeva, the Divine Boar Incarnation.',
    katha: 'When the demon Hiraṇyākṣa submerged Mother Earth into the Garbhodaka Ocean, Lord Viṣṇu manifested as Śrī Varāhadeva, dived into the cosmic waters, slew Hiraṇyākṣa, and gently lifted the Earth upon His glowing tusks.',
  }],
  'Mādhava (Māgha)_G_13': [{
    name: 'Śrī Nityānanda Trayodaśī',
    category: 'appearance',
    fasting: 'Fast till noon',
    significance: 'Appearance of Lord Nityānanda Prabhu in Ekacakrā.',
    katha: 'Lord Balarāma appeared as Śrī Nityānanda Prabhu in Ekacakrā village, West Bengal, to assist Śrī Caitanya Mahāprabhu in distributing Kṛṣṇa-prema without discrimination—famously liberating even Jagāi and Mādhāi through boundless mercy.',
  }],

  // Govinda (Phālguna)
  'Govinda (Phālguna)_K_5': [{
    name: 'Śrīla Bhaktisiddhānta Sarasvatī Ṭhākura Appearance',
    category: 'appearance',
    fasting: 'Fast till noon',
    significance: 'Appearance of Śrīla Bhaktisiddhānta Sarasvatī Ṭhākura in Purī.',
    katha: 'Born as Bimala Prasād in Jagannātha Purī in 1874 to Śrīla Bhaktivinoda Ṭhākura. During Ratha Yātrā as a baby, Lord Jagannātha’s chariot paused at his doorstep and a garland fell from the Deity onto the child—foreshadowing his monumental mission.',
  }],
  'Govinda (Phālguna)_G_15': [{
    name: 'Śrī Gaura Pūrṇimā',
    category: 'appearance',
    fasting: 'Fast till moonrise',
    significance: 'Sacred Appearance of Śrī Caitanya Mahāprabhu in Māyāpura.',
    katha: 'During a lunar eclipse on Phālguna Pūrṇimā in 1486, as everyone in Navadvīpa chanted Hare Kṛṣṇa in the Gaṅgā, Lord Śrī Kṛṣṇa Himself appeared in the golden form of Śrī Caitanya Mahāprabhu to Śacī Mātā and Jagannātha Miśra—inaugurating the yuga-dharma of Saṅkīrtana.',
  }],
};

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const norm360 = (x: number) => ((x % 360) + 360) % 360;

/** Julian Day from UTC Date */
function dateToJD(ms: number): number {
  return ms / 86400000 + 2440587.5;
}

/** Sun apparent ecliptic longitude (deg) */
function sunLongitude(jd: number): number {
  const n = jd - 2451545.0;
  const L = norm360(280.460 + 0.9856474 * n);
  const g = norm360(357.528 + 0.9856003 * n) * DEG;
  return norm360(L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g));
}

/** Moon ecliptic longitude (deg, Meeus truncated series accurate to ~2 arcmin) */
function moonLongitude(jd: number): number {
  const T = (jd - 2451545.0) / 36525;
  const Lp = norm360(218.3164477 + 481267.88123421 * T - 0.0015786 * T * T);
  const D = norm360(297.8501921 + 445267.1114034 * T - 0.0018819 * T * T) * DEG;
  const M = norm360(357.5291092 + 35999.0502909 * T - 0.0001536 * T * T) * DEG;
  const Mp = norm360(134.9633964 + 477198.8675055 * T + 0.0087414 * T * T) * DEG;
  const F = norm360(93.2720950 + 483202.0175233 * T - 0.0036539 * T * T) * DEG;

  const lon =
    Lp +
    6.288774 * Math.sin(Mp) +
    1.274027 * Math.sin(2 * D - Mp) +
    0.658314 * Math.sin(2 * D) +
    0.213618 * Math.sin(2 * Mp) -
    0.185116 * Math.sin(M) -
    0.114332 * Math.sin(2 * F) +
    0.058793 * Math.sin(2 * D - 2 * Mp) +
    0.057066 * Math.sin(2 * D - M - Mp) +
    0.053322 * Math.sin(2 * D + Mp) +
    0.045758 * Math.sin(2 * D - M) -
    0.040923 * Math.sin(M - Mp) -
    0.034720 * Math.sin(D) -
    0.030383 * Math.sin(M + Mp) +
    0.015327 * Math.sin(2 * D - 2 * F);

  return norm360(lon);
}

/** Lahiri Ayanamsa (deg) */
function lahiriAyanamsa(jd: number): number {
  const T = (jd - 2451545.0) / 36525;
  return 23.853 + 1.397 * T;
}

/** Tithi angle in [0..360) */
function tithiAngleAt(jd: number): number {
  return norm360(moonLongitude(jd) - sunLongitude(jd));
}

/** NOAA Sunrise & Sunset in local minutes from midnight [0..1440) */
function computeSunriseSunset(year: number, month1: number, day: number, lat: number, lon: number, tzOffsetMin: number): { sunriseMin: number; sunsetMin: number } {
  const utcMidnight = Date.UTC(year, month1 - 1, day, 0, 0, 0);
  const jdNoon = dateToJD(utcMidnight + 12 * 3600000);
  const T = (jdNoon - 2451545.0) / 36525;

  const L0 = norm360(280.46646 + T * (36000.76983 + T * 0.0003032));
  const M = norm360(357.52911 + T * (35999.05029 - 0.0001537 * T));
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C =
    Math.sin(M * DEG) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * M * DEG) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * M * DEG) * 0.000289;
  const trueLon = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const lambda = trueLon - 0.00569 - 0.00478 * Math.sin(omega * DEG);
  const obliq0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const obliqCorr = obliq0 + 0.00256 * Math.cos(omega * DEG);

  const decl = Math.asin(Math.sin(obliqCorr * DEG) * Math.sin(lambda * DEG));
  const y = Math.tan((obliqCorr / 2) * DEG) ** 2;
  const eqTime =
    4 *
    RAD *
    (y * Math.sin(2 * L0 * DEG) -
      2 * e * Math.sin(M * DEG) +
      4 * e * y * Math.sin(M * DEG) * Math.cos(2 * L0 * DEG) -
      0.5 * y * y * Math.sin(4 * L0 * DEG) -
      1.25 * e * e * Math.sin(2 * M * DEG));

  const cosHA =
    Math.cos(90.833 * DEG) / (Math.cos(lat * DEG) * Math.cos(decl)) -
    Math.tan(lat * DEG) * Math.tan(decl);

  const clampedHA = Math.max(-1, Math.min(1, cosHA));
  const haDeg = Math.acos(clampedHA) * RAD;

  const solarNoonMin = 720 - 4 * lon - eqTime + tzOffsetMin;
  return {
    sunriseMin: Math.round(solarNoonMin - 4 * haDeg),
    sunsetMin: Math.round(solarNoonMin + 4 * haDeg),
  };
}

function formatMinToHHMM(totalMin: number): string {
  const m = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/** Binary search exact JD when angle crosses targetDeg (within ~1 min) */
function findBoundaryJD(jdStart: number, jdEnd: number, getter: (jd: number) => number, targetDeg: number): number {
  let lo = jdStart;
  let hi = jdEnd;
  const aLo = getter(lo);
  const diff = (a: number) => ((a - targetDeg + 540) % 360) - 180;
  if (diff(aLo) > 0) return lo;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    if (diff(getter(mid)) < 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

const TITHI_SIGNIFICANCE: { deity: string; summary: string; sadhana: string }[] = [
  { deity: 'Agni', summary: 'Pratipat — First lunar day marking the opening of the fortnight (pakṣa).', sadhana: 'Auspicious for renewing devotional vows, cleaning the altar, and starting new scriptural reading.' },
  { deity: 'Brahmā', summary: 'Dvitīyā — Second lunar day symbolizing steady growth in spiritual consciousness.', sadhana: 'Favourable for devotee association (sādhu-saṅga), travel for preaching, and kīrtana.' },
  { deity: 'Gaurī', summary: 'Tṛtīyā — Third lunar day blessed with purity, gratitude, and steady service.', sadhana: 'Offer fresh flowers/tulasī with gratitude and practice attentive japa.' },
  { deity: 'Gaṇeśa', summary: 'Caturthī — Fourth lunar day for clearing inner obstacles on the path of bhakti.', sadhana: 'Pray for removal of anarthas (unwanted habits) and dedicate extra focus to morning rounds.' },
  { deity: 'Ananta Śeṣa', summary: 'Pañcamī — Fifth lunar day associated with divine knowledge and Śrīmad-Bhāgavatam.', sadhana: 'Ideal for deep śāstra study (Bhagavad-gītā / Bhāgavatam) and memorizing verses.' },
  { deity: 'Kārttikeya', summary: 'Ṣaṣṭhī — Sixth lunar day emphasizing discipline, enthusiasm, and regulated living.', sadhana: 'Maintain strict sādhana timings, early rising (brahma-muhūrta), and cleanliness.' },
  { deity: 'Sūrya', summary: 'Saptamī — Seventh lunar day illuminated by clarity and steady morning worship.', sadhana: 'Complete your prescribed rounds early before daytime engagements begin.' },
  { deity: 'Śiva / Śrī Kṛṣṇa', summary: 'Aṣṭamī — Eighth lunar day sacred for hearing Hari-kathā and deep remembrance.', sadhana: 'Spend extra time hearing Vaiṣṇava lectures and meditating on Kṛṣṇa’s pastimes.' },
  { deity: 'Durgā', summary: 'Navamī — Ninth lunar day representing unwavering determination in devotional service.', sadhana: 'Strengthen resolve in your four regulative principles and daily service.' },
  { deity: 'Yama / Dharma', summary: 'Daśamī — Tenth lunar day; sacred preparation day before Ekādaśī.', sadhana: 'Take light, simple prasādam and avoid heavy or late-night meals to prepare for Ekādaśī.' },
  { deity: 'Viśvedevā / Śrī Hari', summary: 'Ekādaśī — Eleventh lunar day ("Mādhava-tithi"), Mother of Devotion.', sadhana: 'Fast from all grains, beans, and legumes; increase Hare Kṛṣṇa Mahā-mantra japa, kīrtana, and night vigil.' },
  { deity: 'Lord Viṣṇu', summary: 'Dvādaśī — Twelfth lunar day dedicated to Lord Viṣṇu and breaking the Ekādaśī fast.', sadhana: 'Break fast (pāraṇa) with grains within the prescribed morning window and serve Vaiṣṇavas.' },
  { deity: 'Kāmadeva / Madana-mohana', summary: 'Trayodaśī — Thirteenth lunar day; auspicious for offering loving service to Lord Madana-mohana.', sadhana: 'Serve Vaiṣṇavas, honor prasādam mindfully, and chant extra rounds with devotion.' },
  { deity: 'Śiva / Rudra', summary: 'Caturdaśī — Fourteenth lunar day; intense inward absorption before Pūrṇimā or Amāvasyā.', sadhana: 'Reflect on spiritual progress, read Śrīla Prabhupāda’s books, and avoid unnecessary distractions.' },
  { deity: 'Soma / Pitṛs', summary: 'Pūrṇimā / Amāvasyā — Fifteenth lunar day marking the full or new moon culmination.', sadhana: 'Pūrṇimā is ideal for evening kīrtana & abhiṣeka; Amāvasyā for quiet remembrance and charity.' },
];

export interface PanchangaDay {
  dateStr: string; // YYYY-MM-DD in selected location
  year: number;
  month: number; // 1-12
  day: number;
  weekday: string;
  sunrise: string;
  sunset: string;
  sunriseMin: number;
  sunsetMin: number;
  tithiNum: number; // 1..30
  tithiName: string;
  tithiDeity: string;
  tithiSignificance: string;
  tithiSadhana: string;
  moonIllumination: number; // 0..100%
  tithiEndTime: string; // HH:MM or '*HH:MM' if after midnight
  paksha: 'G' | 'K';
  pakshaLabel: 'Gaura' | 'Kṛṣṇa';
  nakshatra: string;
  nakshatraEndTime: string;
  masa: string;
  gaurabda: number;
  isEkadashi: boolean;
  ekadashiName?: string;
  ekadashiSignificance?: string;
  ekadashiKatha?: string;
  paranaWindow?: string; // e.g. "06:53 - 10:34"
  festivals: VaisnavaFestivalItem[];
}

function jdToLocalTimeStr(jd: number, baseUtcMidnightMs: number, tzOffsetMin: number): string {
  const utcMs = (jd - 2440587.5) * 86400000;
  const localMs = utcMs + tzOffsetMin * 60000;
  const baseLocalMidnight = baseUtcMidnightMs; // since baseUtcMidnightMs is constructed from Date.UTC(y,m-1,d)
  const minFromMidnight = Math.round((localMs - baseLocalMidnight) / 60000);
  if (minFromMidnight >= 1440) {
    return `*${formatMinToHHMM(minFromMidnight)}`;
  }
  return formatMinToHHMM(minFromMidnight);
}

export function computePanchangaDay(year: number, month1: number, day: number, loc: VaisnavaLocation): PanchangaDay {
  const { sunriseMin, sunsetMin } = computeSunriseSunset(year, month1, day, loc.lat, loc.lon, loc.tzOffsetMinutes);
  const baseUtcMidnightMs = Date.UTC(year, month1 - 1, day, 0, 0, 0);
  const sunriseUtcMs = baseUtcMidnightMs + (sunriseMin - loc.tzOffsetMinutes) * 60000;
  const sunriseJD = dateToJD(sunriseUtcMs);
  const arunodayaJD = sunriseJD - 96 / 1440; // 1h 36m before sunrise

  const angleSunrise = tithiAngleAt(sunriseJD);
  const tithiNum = Math.floor(angleSunrise / 12) + 1; // 1..30
  const paksha: 'G' | 'K' = tithiNum <= 15 ? 'G' : 'K';
  const pakshaNum = tithiNum <= 15 ? tithiNum : tithiNum - 15; // 1..15

  // Tithi end time
  const nextTithiTarget = (Math.floor(angleSunrise / 12) + 1) * 12;
  const endJD = findBoundaryJD(sunriseJD, sunriseJD + 1.35, tithiAngleAt, norm360(nextTithiTarget));
  const tithiEndTime = jdToLocalTimeStr(endJD, baseUtcMidnightMs, loc.tzOffsetMinutes);

  // Nakshatra at sunrise
  const siderealMoon = (jd: number) => norm360(moonLongitude(jd) - lahiriAyanamsa(jd));
  const nakStep = 360 / 27;
  const nakAngle = siderealMoon(sunriseJD);
  const nakIdx = Math.floor(nakAngle / nakStep) % 27;
  const nakEndJD = findBoundaryJD(sunriseJD, sunriseJD + 1.35, siderealMoon, norm360((nakIdx + 1) * nakStep));
  const nakshatraEndTime = jdToLocalTimeStr(nakEndJD, baseUtcMidnightMs, loc.tzOffsetMinutes);

  // Vaisnava Masa & Gaurabda (Purnimanta Gaudiya alignment: month changes after Purnima)
  const daysBackToNewMoon = (angleSunrise / 360) * 29.53;
  const newMoonSun = norm360(sunLongitude(sunriseJD - daysBackToNewMoon) - lahiriAyanamsa(sunriseJD - daysBackToNewMoon));
  const masaIdx = (Math.floor(newMoonSun / 30) + (paksha === 'K' ? 2 : 1)) % 12;
  const masa = VAISHNAVA_MASAS[masaIdx];
  // Gaurabda increments around Gaura Purnima (March)
  const gaurabda = month1 <= 2 || (month1 === 3 && masaIdx === 11) ? year - 1487 : year - 1486;

  // Suddha Ekadashi check: Ekadashi (11 or 26) at Arunodaya!
  const arunodayaTithi = Math.floor(tithiAngleAt(arunodayaJD) / 12) + 1;
  const isEkadashiToday =
    (arunodayaTithi === 11 && tithiNum === 11) ||
    (arunodayaTithi === 26 && tithiNum === 26) ||
    ((arunodayaTithi === 11 || arunodayaTithi === 26) && (tithiNum === 12 || tithiNum === 27));

  let isEkadashi = false;
  let ekadashiName: string | undefined;
  let ekadashiSignificance: string | undefined;
  let ekadashiKatha: string | undefined;

  if (isEkadashiToday) {
    // Ensure tomorrow isn't ALSO Ekadashi at Arunodaya (if today is Dasami at Arunodaya, today is skipped)
    isEkadashi = true;
    const key = `${masa}_${paksha}`;
    const info = EKADASHI_NAMES[key];
    ekadashiName = info?.name || 'Śuddhā Ekādaśī';
    ekadashiSignificance = info?.significance || 'Fasting from grains, beans, and legumes in devotion to Lord Hari';
    ekadashiKatha = info?.katha;
  }

  // Parana check: if yesterday was Ekadashi, today is Break Fast day!
  let paranaWindow: string | undefined;
  const prevDate = new Date(Date.UTC(year, month1 - 1, day - 1));
  const prevSunriseMin = computeSunriseSunset(prevDate.getUTCFullYear(), prevDate.getUTCMonth() + 1, prevDate.getUTCDate(), loc.lat, loc.lon, loc.tzOffsetMinutes).sunriseMin;
  const prevSunriseJD = dateToJD(prevDate.getTime() + (prevSunriseMin - loc.tzOffsetMinutes) * 60000);
  const prevArunodayaTithi = Math.floor(tithiAngleAt(prevSunriseJD - 96 / 1440) / 12) + 1;
  const prevSunriseTithi = Math.floor(tithiAngleAt(prevSunriseJD) / 12) + 1;
  const wasYesterdayEkadashi =
    (prevArunodayaTithi === 11 && prevSunriseTithi === 11) ||
    (prevArunodayaTithi === 26 && prevSunriseTithi === 26) ||
    ((prevArunodayaTithi === 11 || prevArunodayaTithi === 26) && (prevSunriseTithi === 12 || prevSunriseTithi === 27));

  if (wasYesterdayEkadashi && !isEkadashi) {
    const oneThirdDayMin = sunriseMin + Math.round((sunsetMin - sunriseMin) / 3);
    let paranaEndMin = oneThirdDayMin;
    if (tithiNum === 12 || tithiNum === 27) {
      const dvadasiEndUtcMs = (endJD - 2440587.5) * 86400000;
      const dvadasiEndLocalMin = Math.round((dvadasiEndUtcMs + loc.tzOffsetMinutes * 60000 - baseUtcMidnightMs) / 60000);
      if (dvadasiEndLocalMin > sunriseMin && dvadasiEndLocalMin < paranaEndMin) {
        paranaEndMin = dvadasiEndLocalMin;
      }
    }
    paranaWindow = `${formatMinToHHMM(sunriseMin)} - ${formatMinToHHMM(paranaEndMin)} (${loc.tzLabel})`;
  }

  // Festivals on this lunar day
  const festivals: PanchangaDay['festivals'] = [];
  const festKey = `${masa}_${paksha}_${pakshaNum}`;
  if (LUNAR_FESTIVALS[festKey]) {
    festivals.push(...LUNAR_FESTIVALS[festKey]);
  }

  const weekday = new Date(Date.UTC(year, month1 - 1, day)).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  const dateStr = `${year}-${String(month1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  const tithiMeta = TITHI_SIGNIFICANCE[(pakshaNum - 1) % 15];
  const moonIllumination = Math.round(((1 - Math.cos(angleSunrise * DEG)) / 2) * 100);

  return {
    dateStr,
    year,
    month: month1,
    day,
    weekday,
    sunrise: formatMinToHHMM(sunriseMin),
    sunset: formatMinToHHMM(sunsetMin),
    sunriseMin,
    sunsetMin,
    tithiNum,
    tithiName: TITHI_NAMES[(tithiNum - 1) % 30],
    tithiDeity: tithiMeta.deity,
    tithiSignificance: tithiMeta.summary,
    tithiSadhana: tithiMeta.sadhana,
    moonIllumination,
    tithiEndTime,
    paksha,
    pakshaLabel: paksha === 'G' ? 'Gaura' : 'Kṛṣṇa',
    nakshatra: NAKSHATRA_NAMES[nakIdx],
    nakshatraEndTime,
    masa,
    gaurabda,
    isEkadashi,
    ekadashiName,
    ekadashiSignificance,
    ekadashiKatha,
    paranaWindow,
    festivals,
  };
}

export function computeMonthPanchanga(year: number, month1: number, loc: VaisnavaLocation): PanchangaDay[] {
  const daysInMonth = new Date(Date.UTC(year, month1, 0)).getUTCDate();
  const list: PanchangaDay[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    list.push(computePanchangaDay(year, month1, d, loc));
  }
  return list;
}

export function findNextEkadashiForLocation(loc: VaisnavaLocation, fromDate = new Date()): {
  day: PanchangaDay;
  daysAway: number;
  label: string;
} | null {
  // Get today's date in the selected timezone
  const localNowMs = fromDate.getTime() + loc.tzOffsetMinutes * 60000;
  const localNow = new Date(localNowMs);
  const startY = localNow.getUTCFullYear();
  const startM = localNow.getUTCMonth() + 1;
  const startD = localNow.getUTCDate();

  for (let offset = 0; offset <= 35; offset++) {
    const dt = new Date(Date.UTC(startY, startM - 1, startD + offset));
    const p = computePanchangaDay(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate(), loc);
    if (p.isEkadashi) {
      const label = offset === 0 ? 'Today!' : offset === 1 ? 'Tomorrow' : `in ${offset} days`;
      return { day: p, daysAway: offset, label };
    }
  }
  return null;
}

export function getLocationToday(loc: VaisnavaLocation, now = new Date()): PanchangaDay {
  const localNow = new Date(now.getTime() + loc.tzOffsetMinutes * 60000);
  return computePanchangaDay(localNow.getUTCFullYear(), localNow.getUTCMonth() + 1, localNow.getUTCDate(), loc);
}
