import { algeriaGeographyData } from "./algeria-geography-data.js";

const choice = (value, fr, en = fr, ar = value) => Object.freeze({ value, label: Object.freeze({ fr, en, ar }) });
const wilayas = new Map(algeriaGeographyData.map(([code, arabic, fr, en, districts]) => [arabic, {
  code, option: choice(arabic, `${code} — ${fr}`, `${code} — ${en}`, `${code} — ${arabic}`),
  districts: new Map(districts.map(([ar, latin, communes]) => [ar, {
    option: choice(ar, latin), communes: Object.freeze(communes.map(([name, latinName]) => choice(name, latinName)))
  }]))
}]));
const empty = Object.freeze([]);
export const birthWilayaOptions = Object.freeze([...wilayas.values()].map(wilaya => wilaya.option));
export const geographyVersion = "2026-07-21";

export function birthDairaOptions(wilaya) {
  const entry = wilayas.get(wilaya);
  return entry ? Object.freeze([...entry.districts.values()].map(district => district.option)) : empty;
}

export function birthCommuneOptions(wilaya, daira) {
  return wilayas.get(wilaya)?.districts.get(daira)?.communes ?? empty;
}
