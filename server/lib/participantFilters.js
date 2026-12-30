/**
 * Participant query filters and category constants (Single-Venue Jaipur Event)
 */

export const CATEGORY_NAMES = {
  "21k": "21 KM Half Marathon",
  "10k": "10 KM Speed Challenge",
  "5k": "5 KM Community Run",
  "2k": "2 KM Family & Senior Run"
};

export function sanitizeDistrictParam(val) {
  if (!val) return "";
  const s = String(val).trim().toLowerCase();
  if (s === "all" || s === "undefined" || s === "null" || s === "समस्त") return "";
  return val.trim();
}

export function buildParticipantFilterWhere({ q = "", category = "", kit = "", tshirt = "", institution = "", prevMarathon = "", prevMarathonDetail = "", ageGroup = "", district = "" }) {
  let whereClause = "WHERE 1=1";
  const args = [];

  const cleanDistrict = sanitizeDistrictParam(district);
  if (cleanDistrict) {
    if (isJaipurDistrictId(cleanDistrict)) {
      whereClause += " AND (LOWER(TRIM(COALESCE(district_id, ''))) IN ('jaipur_comm', 'jpr-comm', 'jpr_comm', 'jaipur', 'jpr', 'jp') OR LOWER(TRIM(COALESCE(district_name, ''))) IN ('jaipur', 'जयपुर (jaipur)', 'जयपुर पुलिस आयुक्तालय'))";
    } else {
      const normDist = cleanDistrict.toLowerCase().replace(/[-\s]+/g, "_");
      const canonical = Object.prototype.hasOwnProperty.call(DISTRICT_DISPLAY_NAMES, normDist)
        ? DISTRICT_DISPLAY_NAMES[normDist].toLowerCase()
        : cleanDistrict.toLowerCase();
      whereClause += " AND (LOWER(TRIM(COALESCE(district_id, ''))) = LOWER(?) OR LOWER(TRIM(COALESCE(district_name, ''))) = LOWER(?))";
      args.push(canonical, canonical);
    }
  }
  if (q) {
    whereClause += " AND (bib_number LIKE ? OR full_name LIKE ? OR mobile LIKE ?)";
    args.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (category && category !== "all") {
    whereClause += " AND category_id = ?";
    args.push(category);
  }
  if (kit === "collected") {
    whereClause += " AND kit_collected = 1";
  } else if (kit === "pending") {
    whereClause += " AND (kit_collected = 0 OR kit_collected IS NULL)";
  }
  if (tshirt && tshirt !== "ALL") {
    whereClause += " AND UPPER(tshirt_size) = ?";
    args.push(tshirt);
  }
  if (institution) {
    if (institution === "__SERVING_POLICE__") {
      whereClause += " AND LOWER(TRIM(COALESCE(institution, ''))) = 'rajasthan police'";
    } else if (institution === "__RETIRED_POLICE__") {
      whereClause += " AND LOWER(TRIM(COALESCE(institution, ''))) LIKE '%retired%'";
    } else if (institution === "__NON_POLICE__") {
      whereClause += " AND LOWER(TRIM(COALESCE(institution, ''))) != 'rajasthan police' AND LOWER(TRIM(COALESCE(institution, ''))) NOT LIKE '%retired%'";
    } else if (institution === "General Citizen") {
      whereClause += " AND COALESCE(NULLIF(TRIM(institution), ''), 'General Citizen') = 'General Citizen'";
    } else {
      whereClause += " AND TRIM(institution) = ?";
      args.push(institution);
    }
  }
  if (prevMarathon === "1" || prevMarathon === "true") {
    whereClause += " AND medical_notes LIKE '%पूर्व मैराथन अनुभव%'";
  }
  if (prevMarathonDetail) {
    const normDetail = prevMarathonDetail.trim().replace(/\s+/g, " ").slice(0, 150);
    if (normDetail === "__UNSPECIFIED__") {
      whereClause += " AND medical_notes LIKE '%पूर्व मैराथन अनुभव%' AND (medical_notes NOT LIKE '%[पूर्व मैराथन अनुभव:%]%' OR TRIM(REGEXP_REPLACE(SUBSTRING_INDEX(SUBSTRING_INDEX(medical_notes, '[पूर्व मैराथन अनुभव:', -1), ']', 1), '[[:space:]]+', ' ')) = '')";
    } else if (normDetail) {
      whereClause += " AND medical_notes LIKE '%[पूर्व मैराथन अनुभव:%]%' AND LOWER(TRIM(REGEXP_REPLACE(SUBSTRING_INDEX(SUBSTRING_INDEX(medical_notes, '[पूर्व मैराथन अनुभव:', -1), ']', 1), '[[:space:]]+', ' '))) = LOWER(?)";
      args.push(normDetail);
    }
  }
  if (ageGroup) {
    if (ageGroup === "Under 18") {
      whereClause += " AND dob IS NOT NULL AND TIMESTAMPDIFF(YEAR, dob, '2027-01-24') < 18";
    } else if (ageGroup === "18-25") {
      whereClause += " AND dob IS NOT NULL AND TIMESTAMPDIFF(YEAR, dob, '2027-01-24') BETWEEN 18 AND 25";
    } else if (ageGroup === "26-30") {
      whereClause += " AND dob IS NOT NULL AND TIMESTAMPDIFF(YEAR, dob, '2027-01-24') BETWEEN 26 AND 30";
    } else if (ageGroup === "31-40") {
      whereClause += " AND dob IS NOT NULL AND TIMESTAMPDIFF(YEAR, dob, '2027-01-24') BETWEEN 31 AND 40";
    } else if (ageGroup === "41-50") {
      whereClause += " AND dob IS NOT NULL AND TIMESTAMPDIFF(YEAR, dob, '2027-01-24') BETWEEN 41 AND 50";
    } else if (ageGroup === "51+") {
      whereClause += " AND dob IS NOT NULL AND TIMESTAMPDIFF(YEAR, dob, '2027-01-24') >= 51";
    } else if (ageGroup === "N/A") {
      whereClause += " AND dob IS NULL";
    }
  }

  return { whereClause, args };
}

const DISTRICT_DISPLAY_NAMES = {
  jaipur: "जयपुर (Jaipur)",
  jaipur_comm: "जयपुर (Jaipur)",
  jpr_comm: "जयपुर (Jaipur)",
  jpr: "जयपुर (Jaipur)",
  jp: "जयपुर (Jaipur)",
  ajmer: "Ajmer",
  ajm: "Ajmer",
  alwar: "Alwar",
  alw: "Alwar",
  balotra: "Balotra",
  blt: "Balotra",
  banswara: "Banswara",
  bsw: "Banswara",
  baran: "Baran",
  brn: "Baran",
  barmer: "Barmer",
  bmr: "Barmer",
  beawar: "Beawar",
  bwr: "Beawar",
  bharatpur: "Bharatpur",
  btp: "Bharatpur",
  bhilwara: "Bhilwara",
  bhl: "Bhilwara",
  bikaner: "Bikaner",
  bkn: "Bikaner",
  bundi: "Bundi",
  bnd: "Bundi",
  chittorgarh: "Chittorgarh",
  cht: "Chittorgarh",
  churu: "Churu",
  chu: "Churu",
  dausa: "Dausa",
  dsa: "Dausa",
  deeg: "Deeg",
  deg: "Deeg",
  dholpur: "Dholpur",
  dhp: "Dholpur",
  didwana: "Didwana-Kuchaman",
  didwana_kuchaman: "Didwana-Kuchaman",
  did: "Didwana-Kuchaman",
  dungarpur: "Dungarpur",
  dng: "Dungarpur",
  hanumangarh: "Hanumangarh",
  hnm: "Hanumangarh",
  jaisalmer: "Jaisalmer",
  jsm: "Jaisalmer",
  jalore: "Jalore",
  jlr: "Jalore",
  jhalawar: "Jhalawar",
  jhl: "Jhalawar",
  jhunjhunu: "Jhunjhunu",
  jjn: "Jhunjhunu",
  jodhpur: "Jodhpur",
  jodhpur_comm: "Jodhpur",
  jdh_comm: "Jodhpur",
  jdh: "Jodhpur",
  karauli: "Karauli",
  krl: "Karauli",
  khairthal: "Khairthal-Tijara",
  khairthal_tijara: "Khairthal-Tijara",
  kht: "Khairthal-Tijara",
  kota: "Kota",
  kota_city: "Kota",
  kota_rural: "Kota",
  kta_city: "Kota",
  kta: "Kota",
  kotputli: "Kotputli-Behror",
  kotputli_behror: "Kotputli-Behror",
  ktp: "Kotputli-Behror",
  nagaur: "Nagaur",
  ngr: "Nagaur",
  pali: "Pali",
  pli: "Pali",
  phalodi: "Phalodi",
  phl: "Phalodi",
  pratapgarh: "Pratapgarh",
  prt: "Pratapgarh",
  rajsamand: "Rajsamand",
  rsm: "Rajsamand",
  salumbar: "Salumbar",
  salumber: "Salumbar",
  slm: "Salumbar",
  sawai_madhopur: "Sawai Madhopur",
  swm: "Sawai Madhopur",
  sikar: "Sikar",
  skr: "Sikar",
  sirohi: "Sirohi",
  srh: "Sirohi",
  sri_ganganagar: "Sri Ganganagar",
  sgn: "Sri Ganganagar",
  tonk: "Tonk",
  tnk: "Tonk",
  udaipur: "Udaipur",
  udr: "Udaipur"
};

export function isJaipurDistrictId(districtId = "") {
  const norm = String(districtId || "").trim().toLowerCase().replace(/[-\s]+/g, "_");
  return norm === "jaipur" || norm === "jaipur_comm" || norm === "jpr_comm" || norm === "jpr" || norm === "jp";
}

export function resolveDistrictDisplayName(districtId = "") {
  const raw = String(districtId || "").trim();
  if (!raw) return "जयपुर (Jaipur)";
  const norm = raw.toLowerCase().replace(/[-\s]+/g, "_");
  if (Object.prototype.hasOwnProperty.call(DISTRICT_DISPLAY_NAMES, norm)) {
    return DISTRICT_DISPLAY_NAMES[norm];
  }
  return raw
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}
