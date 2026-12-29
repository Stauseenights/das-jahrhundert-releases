/**
 * The 1800 gazetteer: which places existed, and what they were called.
 *
 * Natural Earth describes the world of today. Two corrections turn that into a map
 * a player of 1800 would recognise: places founded later are dropped, and places
 * whose modern name is a 20th-century invention get the name the century used.
 *
 * CURATION LIMIT, on purpose: ranks 0–3 (the 457 places that earn a label below
 * zoom 4) were gone through one by one. Rank 4 and beyond — small towns that only
 * surface at deep zoom — got the obvious cases only. Anything uncertain was left
 * alone: a place wrongly kept is a small anachronism, a place wrongly dropped is a
 * hole in the map. Founding dates early in the century (Sokoto 1809) count as
 * existing — the game runs to 1900 and they arrive on time.
 *
 * build-cities.mts reports entries that never match, so typos and stale lines
 * surface on the next build instead of rotting here.
 */

/**
 * Modern name → the name the 19th century used, in the spelling German atlases of
 * the period carried. Matched against both the English and the German field, so
 * either spelling in the source finds its way here.
 */
export const RENAMED: Record<string, string> = {
  // India and Ceylon under the Company — the British spellings are what appeared
  // on every map and in every newspaper of the century.
  Mumbai: "Bombay",
  Chennai: "Madras",
  Bengaluru: "Bangalore",
  Pune: "Poona",
  Kanpur: "Cawnpore",
  Varanasi: "Benares",
  Prayagraj: "Allahabad",
  Visakhapatnam: "Vizagapatam",
  Vadodara: "Baroda",
  Kochi: "Cochin",
  Kozhikode: "Calicut",
  Mangaluru: "Mangalore",
  Mysuru: "Mysore",
  Thiruvananthapuram: "Trivandrum",
  Tiruchirappalli: "Trichinopoly",
  "Hubli-Dharwad": "Dharwar",
  Puducherry: "Pondichéry",
  Sittwe: "Akyab",

  // The Dutch and French East Indies.
  Jakarta: "Batavia",
  "Ho-Chi-Minh-Stadt": "Saigon",

  // The Ottoman Empire.
  Istanbul: "Konstantinopel",
  Izmir: "Smyrna",
  Ankara: "Angora",

  // China's treaty ports, in the spelling of the period's trade reports.
  Guangzhou: "Kanton",
  Nanjing: "Nanking",
  Tianjin: "Tientsin",
  Xiamen: "Amoy",
  Shantou: "Swatow",
  Ningbo: "Ningpo",
  Kaxgar: "Kaschgar",
  // Wuhan is three towns the 20th century merged; the trading city of the 1800s
  // was Hankau on the north bank.
  Wuhan: "Hankau",

  // Japan. The shogun's city was Edo until the emperor moved there in 1868 —
  // Tokio is right for the last third of the century, Edo for the first two.
  Tokio: "Edo",

  // Northern and eastern Europe, where the map still spoke German and Swedish.
  Oslo: "Christiania",
  Helsinki: "Helsingfors",
  Kaliningrad: "Königsberg",
  Bratislava: "Pressburg",
  Ljubljana: "Laibach",
  Zagreb: "Agram",
  Tallinn: "Reval",
  Vilnius: "Wilna",
  Lwiw: "Lemberg",
  Dnipro: "Jekaterinoslaw",
  Wolgograd: "Zarizyn",
  Chișinău: "Kischinew",
  Iași: "Jassy",

  // Portuguese Africa.
  Maputo: "Lourenço Marques",
  "Fort-de-France": "Fort-Royal",
  "Victoria|Seychelles": "L’Établissement du Roi",
  "South Tarawa": "Tarawa (Siedlungen)",
};

/**
 * Places that did not exist in 1800, or were hamlets a map of the day would not
 * carry. Written as the source spells them; add "|Country" where the same name
 * belongs to an older place elsewhere (Victoria in Canada is a gold-rush town,
 * Victoria in the Seychelles is older than the century).
 */
export const FOUNDED_AFTER_1800: ReadonlySet<string> = new Set([
  // Reviewed missing-island towns: see reviews/2026-10-20-inselprovinzen/README.md.
  "Honiara", "Stanley|Falkland Islands", "Nouméa", "Santa Cruz|Ecuador",
  "Port Vila", "Papeete",
  // ---------------------------------------------------------- planned capitals
  "Canberra", "Brasília", "Islamabad", "Abuja", "Naypyidaw",
  "Belmopan", "Gaborone", "Nouakchott", "Dodoma", "Lilongwe", "Yamoussoukro",
  "Nur-Sultan", "Putrajaya", "Chandigarh", "Ottawa",
  "New Delhi", "Amaravati", "Dispur",
  "Sri Jayewardenepura Kotte", "Pretoria", "Bloemfontein",

  // ------------------------------------------------------------------- Africa
  // Colonial foundations, almost all of them harbours and railheads.
  "Addis Ababa", "Nairobi", "Kampala", "Windhoek", "Harare",
  "Lusaka", "Blantyre", "Johannesburg", "Bulawayo", "Port Harcourt",
  "Kinshasa", "Brazzaville", "Dar es Salaam", "Abidjan", "Dakar",
  "Conakry", "Libreville", "Bangui", "N'Djamena", "Yaoundé",
  "Khartoum", "Omdurman", "Port Said", "Bur Sudan", "Juba", "Malakal",
  "Wau", "Kassala", "Dire Dawa", "Djibouti", "Monrovia", "Banjul",
  "Cotonou", "Lomé", "Enugu", "Kaduna", "Eldoret", "Jinja", "Arusha", "Mwanza",
  "Mbeya", "Gulu", "Mbale", "Mbarara", "Masaka", "Moroto", "Meru", "Arua",
  "Durban", "East London", "Gqeberha", "Maseru", "Mbabane", "Welkom",
  "Swakopmund", "Lüderitz", "Keetmanshoop", "Otjiwarongo", "Grootfontein",
  "Beira", "Nacala", "Nampula", "Chitungwiza", "Francistown", "Livingstone",
  "Kitwe", "Kabwe", "Mufulira", "Chipata", "Mzuzu", "Lubumbashi", "Kolwezi",
  "Kisangani", "Mbandaka", "Mbuji-Mayi", "Matadi", "Kananga", "Bandundu",
  "Kalemie", "Goma", "Butembo", "Kikwit",

  // ------------------------------------------------- Australia and New Zealand
  // Only Sydney (1788) predates the century.
  "Melbourne", "Adelaide", "Brisbane", "Perth", "Darwin", "Hobart",
  "Auckland", "Wellington", "Christchurch", "Dunedin", "Alice Springs",
  "Broken Hill", "Kalgoorlie-Boulder", "Karratha", "Port Hedland", "Mount Isa",
  "Gold Coast", "Townsville", "Cairns", "Mandurah", "Whyalla",

  // ------------------------------------------------------------- North America
  // Two Vancouvers and two Portlands, all four founded during the century — the
  // country is spelled out so the entry cannot quietly take a namesake as well.
  "Vancouver|Canada", "Vancouver|United States of America",
  "Portland|United States of America", "Portland|Australia",
  "Winnipeg", "Calgary", "Edmonton", "Regina", "Victoria|Canada",
  "Saskatoon", "Thunder Bay", "Timmins", "Yellowknife", "Whitehorse", "Dawson",
  "Iqaluit", "Labrador City", "Fort McMurray", "Prince Rupert", "Brandon",
  "Fort Smith", "North Bay", "Resolute Bay", "Cambridge Bay", "Arctic Bay",
  "Chesterfield Inlet",
  "Salt Lake City", "Denver", "Seattle", "Chicago", "Dallas",
  "Houston", "Phoenix", "Las Vegas", "Miami", "Atlanta", "Kansas City",
  "Minneapolis", "Omaha", "Oklahoma City", "Tulsa", "Colorado Springs",
  "Sacramento", "San Jose", "Fresno", "Anchorage",
  "Milwaukee", "Memphis", "Indianapolis", "Bismarck", "Cheyenne", "Boise",
  "Helena", "Pierre",
  "Fargo", "Sioux Falls", "Des Moines", "Topeka", "Olympia", "Tallahassee",
  "Jackson", "Montgomery", "Austin", "Amarillo", "El Paso", "Corpus Christi",
  "Reno", "Spokane", "Missoula", "Billings", "Casper", "Great Falls", "Elko",
  "Flagstaff", "Minot", "International Falls", "Bethel", "Nome", "Juneau",
  "Fairbanks", "Valdez", "Prudhoe Bay", "Cold Bay", "Syracuse", "Saint Paul",
  "Jacksonville", "Orlando", "Tampa", "Shreveport", "Fort Worth", "Eureka",
  "Salem|United States of America",

  // ------------------------------------------------------------- Latin America
  "Cancún", "Tijuana", "Mexicali", "Nogales", "Nuevo Laredo", "Torreón",
  "Tampico", "Ciudad Guayana", "Puerto Ayacucho", "Leticia", "Mitú",
  "Iquitos", "Pucallpa", "Chimbote", "Riberalta", "Cruzeiro do Sul",
  "Rio Branco", "Porto Velho", "Ji-Paraná", "Vilhena", "Alta Floresta",
  "Colíder", "Alvorada", "Boa Vista", "Marabá", "Campo Grande", "Goiânia",
  "Petrolina", "Barreiras", "Caxias do Sul", "Ponta Grossa", "Uberlândia",
  "Vitória da Conquista", "Ribeirão Preto", "Teresina", "Antofagasta",
  "Punta Arenas", "Puerto Montt", "Coyhaique", "El Calafate",
  "Río Gallegos", "Puerto Deseado", "Rawson", "Neuquén", "Bariloche",
  "Comodoro Rivadavia", "Santa Rosa de Toay", "Posadas", "Formosa",
  "Bahía Blanca", "Mar del Plata", "Ciudad del Este",

  // ---------------------------------------------------------------------- Asia
  "Hong Kong", "Singapore", "Tel Aviv", "Amman",
  "Kuwait City", "Doha", "Abu Dhabi", "Dubai", "Riyadh",
  "Kuala Lumpur", "Sapporo", "Harbin", "Daqing", "Shenzhen", "Golmud",
  "Erdenet", "Bhilai", "Jamshedpur", "Faridabad", "Ghaziabad",
  "Almaty", "Bischkek", "Aşgabat", "Duschanbe", "Qysylorda", "Aqtöbe",
  "Nukus", "Türkmenbaşy", "Qaraghandy", "Ekibastus", "Rudny", "Taras",

  // -------------------------------------------------------------------- Russia
  // The Trans-Siberian and the Five-Year Plans built most of these.
  "Vladivostok", "Novosibirsk", "Chabarowsk",
  "Blagoweschtschensk", "Juschno-Sachalinsk", "Magadan", "Murmansk",
  "Magnitogorsk", "Norilsk", "Workuta", "Angarsk", "Bratsk", "Ust-Ilimsk",
  "Kemerowo", "Grosny", "Sotschi", "Longyearbyen", "Mirny", "Dikson", "Tiksi",
  "Aldan", "Anadyr", "Ugolnyje Kopi", "Ocha", "Dalnegorsk",
]);

/** No verified town at the modern marker in 1800; their inhabited islands remain. */
export const UNVERIFIED_1800_TOWNS: ReadonlySet<string> = new Set(["Palikir", "Majuro"]);
