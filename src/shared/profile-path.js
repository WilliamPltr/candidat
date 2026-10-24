// Read a value from the profile with a dotted key such as "education[0].school".
// "[*]" maps over a list: "languages[*].language" -> ["French", "English", ...].
export function getByKey(profile, key) {
  const parts = key.split(".");
  let value = profile;
  for (let i = 0; i < parts.length; i++) {
    const m = /^(\w+)(?:\[(\d+|\*)\])?$/.exec(parts[i]);
    if (!m || value === null || typeof value !== "object") return undefined;
    value = value[m[1]];
    if (m[2] === "*") {
      if (!Array.isArray(value)) return undefined;
      const rest = parts.slice(i + 1).join(".");
      return rest ? value.map((item) => getByKey(item, rest)).filter((v) => v !== undefined) : value;
    }
    if (m[2] !== undefined) value = Array.isArray(value) ? value[Number(m[2])] : undefined;
  }
  return value;
}

// Placeholders such as "<A COMPLETER>" count as missing data.
export function isMissing(value) {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim() === "" || /^<\s*a completer/i.test(value.trim().normalize("NFD").replace(/[̀-ͯ]/g, ""));
  if (Array.isArray(value)) return value.length === 0 || value.every(isMissing);
  return false;
}
