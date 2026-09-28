const normalize = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/gu, "").toLocaleLowerCase();

export const matchesSearch = (query, ...fields) => {
  const term = normalize(query.trim());
  return !term || fields.some(field => normalize(field).includes(term));
};
